import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db } from '@/lib/db';
import { useLang } from '@/lib/i18n';
import { medicineLabel, type Medicine } from '@/lib/medicines';
import MedicinePicker from '@/components/MedicinePicker';
import { BANGLADESH_DIVISIONS, bboxAround, directionsUrl, divisionOfDistrict, haversineKm } from '@/lib/geo';
import { fetchNominatimBoundedPharmacies, geocodeAddress, type GeocodeResult } from '@/lib/geocode';
import {
  fetchNearbyOsmPharmaciesDetailed,
  OverpassError,
  type OsmPharmacy,
} from '@/lib/overpass';
import {
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Icon,
  Notice,
  PageHeader,
  Pill,
  Spinner,
  btn,
  inputCls,
  useAsync,
} from '@/components/ui';

const MapView = lazy(() => import('@/components/MapView'));

interface Area {
  id: string;
  district: string;
  locality: string;
  lat: number | null;
  lng: number | null;
}

interface Pharmacy {
  id: string;
  name: string;
  phone: string | null;
  address: string;
  area_id: string | null;
  lat: number | null;
  lng: number | null;
  approved: boolean;
}

interface Stock {
  pharmacy_id: string;
  status: 'in_stock' | 'low_stock' | 'out_of_stock';
  price_bdt: number | null;
  updated_at: string;
}

type DiscoveryMode = 'all_community' | 'verified_only' | 'verified_stock';
type StockSubFilter = 'available' | 'in_stock';
type OsmStatus = 'idle' | 'loading' | 'success' | 'empty' | 'timeout' | 'error';

export default function MediFind() {
  const { t } = useLang();
  const [params, setParams] = useSearchParams();
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [discoveryMode, setDiscoveryMode] = useState<DiscoveryMode>('all_community');
  const [stockFilter, setStockFilter] = useState<StockSubFilter>('available');

  const [division, setDivision] = useState('');
  const [district, setDistrict] = useState('');
  const [areaId, setAreaId] = useState('');
  const [addressQuery, setAddressQuery] = useState('');
  const [geocoded, setGeocoded] = useState<GeocodeResult | null>(null);
  const [geocodeBusy, setGeocodeBusy] = useState(false);
  const [geocodeErr, setGeocodeErr] = useState('');

  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [radius, setRadius] = useState(3);
  const [geoErr, setGeoErr] = useState('');
  const [locating, setLocating] = useState(false);

  const [osmItems, setOsmItems] = useState<OsmPharmacy[]>([]);
  const [osmStatus, setOsmStatus] = useState<OsmStatus>('idle');
  const [osmErr, setOsmErr] = useState('');
  const [osmEndpoint, setOsmEndpoint] = useState('');
  const [osmFromCache, setOsmFromCache] = useState(false);
  const [osmLoadedFor, setOsmLoadedFor] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const medId = medicine?.id ?? params.get('medicine') ?? '';

  const data = useAsync(async () => {
    const [areas, pharmacies, stock, med] = await Promise.all([
      db.all<Area>('service_areas', { order: ['district'] }),
      db.all<Pharmacy>('pharmacies', { eq: { approved: true } }),
      medId ? db.all<Stock>('pharmacy_stock', { eq: { medicine_id: medId } }) : Promise.resolve([] as Stock[]),
      medId && !medicine ? db.get<Medicine>('medicines', medId) : Promise.resolve(null),
    ]);
    if (med) setMedicine(med);
    return { areas, pharmacies, stock };
  }, [medId]);

  const selectedArea = useMemo(
    () => (data.data?.areas ?? []).find((a) => a.id === areaId) ?? null,
    [data.data, areaId],
  );

  // Reference point priority: user GPS > explicit free-text geocoded address > selected locality centroid
  const refCenter = useMemo(() => {
    if (me) return { lat: me.lat, lng: me.lng, label: 'your GPS location' };
    if (geocoded) return { lat: geocoded.lat, lng: geocoded.lng, label: geocoded.displayName };
    if (selectedArea?.lat != null && selectedArea?.lng != null) {
      return {
        lat: selectedArea.lat,
        lng: selectedArea.lng,
        label: `${selectedArea.locality}, ${selectedArea.district}`,
      };
    }
    return null;
  }, [me, geocoded, selectedArea]);

  const runOsmDiscovery = useCallback(
    async (
      center: { lat: number; lng: number; label: string },
      searchRadiusKm: number,
      bypassCache = false,
    ) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setOsmStatus('loading');
      setOsmErr('');
      try {
        const osmRadius = Math.max(1, Math.min(5, searchRadiusKm));
        const res = await fetchNearbyOsmPharmaciesDetailed(
          { lat: center.lat, lng: center.lng },
          osmRadius,
          fetch,
          { bypassCache, signal: ctrl.signal },
        );
        if (ctrl.signal.aborted) return;
        setOsmItems(res.items);
        setOsmEndpoint(res.endpoint);
        setOsmFromCache(res.fromCache);
        setOsmLoadedFor(`${center.label} (${osmRadius} km)`);
        setOsmStatus(res.items.length === 0 ? 'empty' : 'success');
      } catch (e) {
        if ((e as Error).name === 'AbortError' && ctrl.signal.aborted) return;
        setOsmItems([]);
        setOsmLoadedFor(`${center.label} (${Math.min(5, searchRadiusKm)} km)`);
        if (e instanceof OverpassError && e.kind === 'timeout') {
          setOsmStatus('timeout');
          setOsmErr(e.message);
        } else {
          setOsmStatus('error');
          setOsmErr((e as Error).message || 'OpenStreetMap pharmacy search failed.');
        }
      }
    },
    [],
  );

  // Auto-discover nearby OpenStreetMap community pharmacies when coordinates change in default community mode
  useEffect(() => {
    if (discoveryMode !== 'all_community' || !refCenter) {
      return;
    }
    void runOsmDiscovery(refCenter, radius, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [discoveryMode, refCenter, radius, runOsmDiscovery]);

  const locate = () => {
    if (!navigator.geolocation) {
      setGeoErr('Geolocation is not supported in this browser. Search by Area or free-text address instead.');
      return;
    }
    setLocating(true);
    setGeoErr('');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const coords = { lat: p.coords.latitude, lng: p.coords.longitude };
        setGeocoded(null);
        setGeocodeErr('');
        setMe(coords);
        setDiscoveryMode('all_community');
        setLocating(false);
      },
      (e) => {
        setGeoErr(
          e.code === 1
            ? 'Location permission was denied. Select a Division, District, Area or enter an address above.'
            : 'Could not determine your GPS location. Select an Area or enter an address instead.',
        );
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  };

  const searchAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = addressQuery.trim();
    if (!cleaned) return;
    setGeocodeBusy(true);
    setGeocodeErr('');
    setGeoErr('');
    try {
      const hit = await geocodeAddress(cleaned, data.data?.areas ?? []);
      if (!hit) {
        setGeocodeErr(
          `Could not locate "${cleaned}" in Bangladesh. Try a neighborhood + city (e.g., "Mirpur 10, Dhaka" or "Dhanmondi 27, Dhaka") or select from the Area list.`,
        );
        return;
      }
      setMe(null);
      setAreaId('');
      setGeocoded(hit);
      setDiscoveryMode('all_community');
    } catch (er) {
      setGeocodeErr((er as Error).message);
    } finally {
      setGeocodeBusy(false);
    }
  };

  const districts = useMemo(() => {
    const all = [...new Set((data.data?.areas ?? []).map((a) => a.district))].sort();
    return division ? all.filter((d) => divisionOfDistrict(d) === division) : all;
  }, [data.data, division]);

  const areas = useMemo(
    () =>
      (data.data?.areas ?? []).filter((a) => {
        if (district && a.district !== district) return false;
        if (division && divisionOfDistrict(a.district) !== division) return false;
        return true;
      }),
    [data.data, division, district],
  );

  const verifiedList = useMemo(() => {
    if (!data.data) return [];
    const areaMap = new Map(data.data.areas.map((a) => [a.id, a]));
    const stockMap = new Map(data.data.stock.map((s) => [s.pharmacy_id, s]));

    return data.data.pharmacies
      .filter((p) => {
        if (discoveryMode !== 'verified_stock') {
          if (!medId) return true;
          // In All / Verified Only modes, include verified pharmacies even if stock row isn't restricting discovery
          return true;
        }
        if (!medId) return false;
        const st = stockMap.get(p.id);
        if (!st) return false;
        if (stockFilter === 'in_stock') return st.status === 'in_stock';
        return st.status === 'in_stock' || st.status === 'low_stock';
      })
      .filter((p) => !areaId || p.area_id === areaId)
      .filter((p) => {
        if (!district && !division) return true;
        const a = p.area_id ? areaMap.get(p.area_id) : undefined;
        if (district && a?.district !== district) return false;
        if (division && (!a || divisionOfDistrict(a.district) !== division)) return false;
        return true;
      })
      .map((p) => ({
        p,
        stock: stockMap.get(p.id),
        area: p.area_id ? areaMap.get(p.area_id) : undefined,
        km: refCenter && p.lat != null && p.lng != null ? haversineKm(refCenter, { lat: p.lat, lng: p.lng }) : null,
      }))
      .filter((x) => (!me && !geocoded) || (x.km != null && x.km <= radius))
      .sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || a.p.name.localeCompare(b.p.name));
  }, [data.data, discoveryMode, medId, stockFilter, areaId, district, division, refCenter, me, geocoded, radius]);

  const visibleOsm = useMemo(() => {
    if (discoveryMode !== 'all_community') return [];
    return osmItems.filter((o) => o.distanceKm <= radius);
  }, [osmItems, discoveryMode, radius]);

  const points = useMemo(() => {
    const vPts = verifiedList
      .filter((x) => x.p.lat != null && x.p.lng != null)
      .map((x) => ({
        id: x.p.id,
        lat: x.p.lat!,
        lng: x.p.lng!,
        name: x.p.name,
        sub: x.p.address,
        verified: true,
      }));
    const oPts = visibleOsm.map((o) => ({
      id: o.id,
      lat: o.lat,
      lng: o.lng,
      name: o.name,
      sub: o.address ?? undefined,
      verified: false,
    }));
    return [...vPts, ...oPts];
  }, [verifiedList, visibleOsm]);

  const tone = { in_stock: 'green', low_stock: 'amber', out_of_stock: 'red' } as const;

  const clearMedicine = () => {
    setMedicine(null);
    if (discoveryMode === 'verified_stock') setDiscoveryMode('all_community');
    if (params.has('medicine')) {
      const next = new URLSearchParams(params);
      next.delete('medicine');
      setParams(next);
    }
  };

  return (
    <>
      <PageHeader
        icon="pin"
        title="MediFind"
        subtitle="Discover nearby pharmacies by Bangladesh Area, free-text address (Nominatim), or GPS — distinguishing verified MedicineKhoj pharmacies from unverified OpenStreetMap community listings."
      />

      <div className="mb-4 flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-sm" role="tablist" aria-label="Discovery filter mode">
        {(
          [
            ['all_community', 'All nearby community listings'],
            ['verified_only', 'MedicineKhoj verified pharmacies'],
            ['verified_stock', 'Verified stock availability'],
          ] as [DiscoveryMode, string][]
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={discoveryMode === mode}
            onClick={() => setDiscoveryMode(mode)}
            className={
              discoveryMode === mode
                ? btn.primary
                : 'inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-semibold text-navy-600 transition hover:bg-mint-50 hover:text-emerald-900'
            }
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[370px_1fr]">
        <Card className="h-fit">
          <div className="grid gap-4">
            <Field label="Search address or locality (Bangladesh)">
              <form onSubmit={searchAddress} className="flex gap-2">
                <input
                  id="medifind-address-input"
                  className={inputCls}
                  value={addressQuery}
                  onChange={(e) => setAddressQuery(e.target.value)}
                  placeholder="e.g., Mirpur 10, Dhaka or Dhanmondi 27"
                />
                <button type="submit" className={`${btn.primary} shrink-0`} disabled={geocodeBusy || !addressQuery.trim()}>
                  {geocodeBusy ? 'Finding…' : 'Locate'}
                </button>
              </form>
              {geocoded && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-mint-50 px-3 py-2 text-xs text-navy-800">
                  <span className="min-w-0 break-words font-medium">
                    Using: {geocoded.displayName} ({geocoded.lat.toFixed(4)}, {geocoded.lng.toFixed(4)})
                  </span>
                  <button
                    type="button"
                    className="font-semibold text-emerald-800 underline"
                    onClick={() => {
                      setGeocoded(null);
                      setAddressQuery('');
                      setOsmItems([]);
                      setOsmStatus('idle');
                      setOsmLoadedFor('');
                    }}
                  >
                    Clear
                  </button>
                </div>
              )}
              {geocodeErr && <p className="mt-2 text-xs font-medium text-red-700">{geocodeErr}</p>}
            </Field>

            <div className="grid gap-3 border-t border-mint-100 pt-3">
              <Field label="Division">
                <select
                  aria-label="Division"
                  className={inputCls}
                  value={division}
                  onChange={(e) => {
                    setDivision(e.target.value);
                    setDistrict('');
                    setAreaId('');
                    setGeocoded(null);
                    setOsmItems([]);
                    setOsmStatus('idle');
                  }}
                >
                  <option value="">All 8 divisions</option>
                  {BANGLADESH_DIVISIONS.map((dv) => (
                    <option key={dv} value={dv}>
                      {dv}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="District">
                <select
                  aria-label="District"
                  className={inputCls}
                  value={district}
                  onChange={(e) => {
                    setDistrict(e.target.value);
                    setAreaId('');
                    setGeocoded(null);
                    setOsmItems([]);
                    setOsmStatus('idle');
                  }}
                >
                  <option value="">{t('All districts')}</option>
                  {districts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Area">
                <select
                  aria-label="Area"
                  className={inputCls}
                  value={areaId}
                  onChange={(e) => {
                    setAreaId(e.target.value);
                    setGeocoded(null);
                    setMe(null);
                    setOsmErr('');
                    if (!e.target.value) {
                      setOsmItems([]);
                      setOsmStatus('idle');
                      setOsmLoadedFor('');
                    }
                  }}
                >
                  <option value="">{t('All areas')}</option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.locality} ({a.district})
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid gap-2.5 border-t border-mint-100 pt-3">
              <button type="button" className={btn.secondary} onClick={locate} disabled={locating}>
                <Icon name="nav" />
                {locating ? 'Locating GPS…' : t('Use my location')}
              </button>

              {me && (
                <button
                  type="button"
                  className="min-h-[36px] text-left text-xs font-medium text-emerald-800 underline"
                  onClick={() => {
                    setMe(null);
                    setOsmItems([]);
                    setOsmStatus('idle');
                    setOsmLoadedFor('');
                  }}
                >
                  Clear GPS location ({me.lat.toFixed(4)}, {me.lng.toFixed(4)})
                </button>
              )}

              {refCenter && (
                <Field label="Search radius">
                  <select className={inputCls} value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
                    {[2, 3, 5, 10, 25].map((r) => (
                      <option key={r} value={r}>
                        {r} km {r > 5 ? '(OSM capped at 5 km)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              {discoveryMode === 'all_community' && (
                <button
                  type="button"
                  className={btn.primary}
                  disabled={osmStatus === 'loading' || !refCenter}
                  onClick={() => refCenter && void runOsmDiscovery(refCenter, radius, true)}
                >
                  <Icon name="pin" />
                  {osmStatus === 'loading'
                    ? 'Searching OpenStreetMap…'
                    : osmLoadedFor
                      ? 'Refresh nearby pharmacies'
                      : 'Search nearby OpenStreetMap pharmacies'}
                </button>
              )}

              {!refCenter && (
                <p className="text-xs text-navy-500">
                  Enter a Bangladesh address above, choose an Area, or click “Use my location” to discover nearby community pharmacies.
                </p>
              )}
            </div>

            <div className="grid gap-3 border-t border-mint-100 pt-3">
              <Field label="Medicine filter (for verified pharmacy stock)">
                {medicine ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-mint-100 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-semibold">{medicineLabel(medicine)}</span>
                    <button className="min-h-[44px] min-w-[44px] text-emerald-800" aria-label="Clear medicine" onClick={clearMedicine}>
                      <Icon name="x" />
                    </button>
                  </div>
                ) : (
                  <MedicinePicker showBrowseOnFocus onSelect={setMedicine} />
                )}
              </Field>

              {discoveryMode === 'verified_stock' && (
                <Field label="Verified stock status">
                  <select
                    className={inputCls}
                    value={stockFilter}
                    onChange={(e) => setStockFilter(e.target.value as StockSubFilter)}
                  >
                    <option value="available">In stock or Low stock</option>
                    <option value="in_stock">In stock only</option>
                  </select>
                </Field>
              )}
            </div>

            {geoErr && <ErrorBox message={geoErr} />}
          </div>
        </Card>

        <div className="grid min-w-0 gap-4">
          {data.loading && <Spinner />}
          {data.error && <ErrorBox message={data.error} onRetry={data.reload} />}

          {!data.loading && !data.error && (
            <>
              <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-soft">
                <Suspense fallback={<Spinner />}>
                  <MapView
                    points={points}
                    user={me}
                    areaCenter={
                      geocoded
                        ? { lat: geocoded.lat, lng: geocoded.lng }
                        : selectedArea?.lat != null && selectedArea?.lng != null
                          ? { lat: selectedArea.lat, lng: selectedArea.lng }
                          : null
                    }
                  />
                </Suspense>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-navy-500">
                <Pill tone="green">Emerald pin = Verified MedicineKhoj pharmacy ({verifiedList.length})</Pill>
                <Pill tone="amber">Amber pin = Unverified OpenStreetMap listing ({visibleOsm.length})</Pill>
              </div>

              {discoveryMode === 'all_community' && (
                <section aria-labelledby="osm-heading" className="grid gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 id="osm-heading" className="font-display text-lg font-semibold">
                      OpenStreetMap community pharmacies ({visibleOsm.length})
                    </h2>
                    {osmLoadedFor && (
                      <span className="text-xs text-navy-500">
                        Around {osmLoadedFor}
                        {osmFromCache ? ' · cached' : osmEndpoint ? ` · ${new URL(osmEndpoint).hostname}` : ''}
                      </span>
                    )}
                  </div>

                  {osmStatus === 'loading' && (
                    <Card className="flex items-center gap-3 border-mint-200 bg-mint-50/40">
                      <Spinner />
                      <p className="text-sm font-medium text-navy-700">
                        Searching nearby OpenStreetMap community pharmacies around {refCenter?.label ?? 'selected location'}…
                      </p>
                    </Card>
                  )}

                  {osmStatus === 'timeout' && (
                    <Notice tone="warn">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-semibold">OpenStreetMap Overpass request timed out</p>
                          <p className="mt-0.5 text-sm">{osmErr}</p>
                        </div>
                        {refCenter && (
                          <div className="flex shrink-0 flex-wrap gap-2">
                            <button
                              type="button"
                              className={btn.primary}
                              onClick={() => void runOsmDiscovery(refCenter, radius, true)}
                            >
                              Retry search
                            </button>
                            <button
                              type="button"
                              className={btn.secondary}
                              onClick={async () => {
                                setOsmStatus('loading');
                                setOsmErr('');
                                try {
                                  const eff = Math.max(1, Math.min(5, radius));
                                  const nomItems = await fetchNominatimBoundedPharmacies(
                                    refCenter,
                                    bboxAround(refCenter, eff),
                                    haversineKm,
                                    eff,
                                  );
                                  setOsmItems(nomItems);
                                  setOsmEndpoint('https://nominatim.openstreetmap.org');
                                  setOsmFromCache(false);
                                  setOsmLoadedFor(`${refCenter.label} (${eff} km)`);
                                  setOsmStatus(nomItems.length ? 'success' : 'empty');
                                } catch (nomErr) {
                                  setOsmStatus('error');
                                  setOsmErr((nomErr as Error).message);
                                }
                              }}
                            >
                              Try Nominatim backup
                            </button>
                          </div>
                        )}
                      </div>
                    </Notice>
                  )}

                  {osmStatus === 'error' && (
                    <div className="space-y-2">
                      <ErrorBox
                        message={osmErr}
                        onRetry={refCenter ? () => void runOsmDiscovery(refCenter, radius, true) : undefined}
                      />
                      {refCenter && (
                        <button
                          type="button"
                          className={btn.secondary}
                          onClick={async () => {
                            setOsmStatus('loading');
                            setOsmErr('');
                            try {
                              const eff = Math.max(1, Math.min(5, radius));
                              const nomItems = await fetchNominatimBoundedPharmacies(
                                refCenter,
                                bboxAround(refCenter, eff),
                                haversineKm,
                                eff,
                              );
                              setOsmItems(nomItems);
                              setOsmEndpoint('https://nominatim.openstreetmap.org');
                              setOsmFromCache(false);
                              setOsmLoadedFor(`${refCenter.label} (${eff} km)`);
                              setOsmStatus(nomItems.length ? 'success' : 'empty');
                            } catch (nomErr) {
                              setOsmStatus('error');
                              setOsmErr((nomErr as Error).message);
                            }
                          }}
                        >
                          Try Nominatim backup
                        </button>
                      )}
                    </div>
                  )}

                  {osmStatus === 'idle' && !refCenter && (
                    <EmptyState
                      title="Choose a location to discover nearby pharmacies"
                      text="Type a Bangladesh neighborhood/address (e.g., Mirpur 10, Dhaka), pick an Area from the sidebar, or click Use my location to load real OpenStreetMap pharmacy listings automatically."
                    />
                  )}

                  {osmStatus === 'empty' && (
                    <EmptyState
                      title="No OpenStreetMap pharmacies found within radius"
                      text={`OpenStreetMap returned 0 mapped pharmacies within ${Math.min(5, radius)} km of ${refCenter?.label || 'this location'}. Try another nearby area or check MedicineKhoj verified pharmacies.`}
                      action={
                        radius < 5 ? (
                          <button type="button" className={btn.secondary} onClick={() => setRadius(5)}>
                            Expand radius to 5 km
                          </button>
                        ) : undefined
                      }
                    />
                  )}

                  {osmStatus === 'success' && visibleOsm.length > 0 && (
                    <ul className="grid gap-3">
                      {visibleOsm.map((o) => (
                        <li key={o.id}>
                          <Card className="flex flex-col gap-3 border-amber-200 bg-amber-50/30 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-display text-lg font-semibold text-navy-900">
                                  {o.name}
                                  {o.nameBn ? ` (${o.nameBn})` : ''}
                                </h3>
                                <Pill tone="amber">Unverified · OpenStreetMap</Pill>
                              </div>
                              <p className="mt-0.5 break-words text-sm text-navy-700">
                                {o.address || 'Street address not recorded on OpenStreetMap'}
                              </p>
                              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy-500">
                                {o.phone ? (
                                  <a href={`tel:${o.phone}`} className="font-semibold text-emerald-800 underline">
                                    {o.phone}
                                  </a>
                                ) : (
                                  <span>Phone not listed</span>
                                )}
                                <span>
                                  Coords: {o.lat.toFixed(5)}, {o.lng.toFixed(5)}
                                </span>
                                <a className="underline" href={o.osmUrl} target="_blank" rel="noreferrer noopener">
                                  OSM source
                                </a>
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <Pill tone="navy">{o.distanceKm.toFixed(2)} km</Pill>
                                <Pill tone="amber">Stock unknown (unverified map listing)</Pill>
                                {o.openingHours && <span className="text-xs text-navy-500">Hours: {o.openingHours}</span>}
                              </div>
                            </div>
                            <a
                              className={btn.secondary}
                              href={directionsUrl({ lat: o.lat, lng: o.lng, name: o.name, address: o.address ?? undefined })}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              <Icon name="nav" />
                              {t('Get directions')}
                            </a>
                          </Card>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <section aria-labelledby="verified-heading" className="grid gap-3 pt-1">
                <h2 id="verified-heading" className="font-display text-lg font-semibold">
                  Verified MedicineKhoj pharmacies ({verifiedList.length})
                </h2>

                {discoveryMode === 'verified_stock' && !medId ? (
                  <EmptyState
                    title="Select a medicine to filter verified stock"
                    text="Pick a medicine in the sidebar to check which MedicineKhoj-approved pharmacies currently report In stock or Low stock, or switch to All nearby community listings."
                    action={
                      <button type="button" className={btn.secondary} onClick={() => setDiscoveryMode('all_community')}>
                        Show all nearby community listings
                      </button>
                    }
                  />
                ) : verifiedList.length === 0 ? (
                  <EmptyState
                    title="No verified MedicineKhoj pharmacies match"
                    text={
                      data.data?.pharmacies.length
                        ? 'No admin-approved MedicineKhoj pharmacy matches the current location, medicine, or stock filter.'
                        : 'Zero verified pharmacies are currently listed in this greenfield database (no fake pharmacies are seeded). Switch to All nearby community listings above to discover real OpenStreetMap pharmacies nearby.'
                    }
                  />
                ) : (
                  <ul className="grid gap-3">
                    {verifiedList.map(({ p, stock, area, km }) => (
                      <li key={p.id}>
                        <Card className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-display text-lg font-semibold">{p.name}</h3>
                              <Pill tone="green">Verified pharmacy</Pill>
                            </div>
                            <p className="mt-0.5 break-words text-sm text-navy-700">
                              {p.address}
                              {area ? ` · ${area.locality}, ${area.district}` : ''}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy-500">
                              {p.phone && (
                                <a href={`tel:${p.phone}`} className="font-semibold text-emerald-800 underline">
                                  {p.phone}
                                </a>
                              )}
                              {p.lat != null && p.lng != null && (
                                <span>
                                  Coords: {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
                                </span>
                              )}
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              {km != null && <Pill tone="navy">{km.toFixed(2)} km</Pill>}
                              {stock ? (
                                <>
                                  <Pill tone={tone[stock.status]}>
                                    {t(
                                      {
                                        in_stock: 'In stock',
                                        low_stock: 'Low stock',
                                        out_of_stock: 'Out of stock',
                                      }[stock.status],
                                    )}
                                  </Pill>
                                  {stock.price_bdt != null && <span className="text-sm font-semibold">৳{stock.price_bdt}</span>}
                                  <span className="text-xs text-navy-500">
                                    Stock updated {new Date(stock.updated_at).toLocaleString()}
                                  </span>
                                </>
                              ) : (
                                <span className="text-xs text-navy-500">No stock entry recorded</span>
                              )}
                            </div>
                          </div>
                          <a
                            className={btn.primary}
                            href={directionsUrl({ ...p, address: p.address })}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            <Icon name="nav" />
                            {t('Get directions')}
                          </a>
                        </Card>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <Notice>
                <strong>Verified vs. Community Map Data:</strong> Verified pharmacies are registered and approved on MedicineKhoj with pharmacy-submitted stock timestamps. OpenStreetMap results come from public community map contributors (&copy; OpenStreetMap contributors, ODbL) and have not been verified for licence or stock — always confirm in person or by phone.
              </Notice>
            </>
          )}
        </div>
      </div>
    </>
  );
}
