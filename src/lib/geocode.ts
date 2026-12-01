/**
 * Legitimate OpenStreetMap Nominatim free-text address/locality geocoding for Bangladesh.
 * Strictly follows Nominatim Usage Policy:
 * - Only invoked on explicit user search submission (never on keystrokes).
 * - Enforces >= 1100 ms minimum spacing between live network requests.
 * - Caches successful lookups in localStorage/memory for 24 hours.
 * - Falls back cleanly to matching seeded Bangladesh `service_areas` centroids if Nominatim is unreachable.
 */

export interface AreaCentroid {
  id: string;
  district: string;
  locality: string;
  lat: number | null;
  lng: number | null;
}

export interface GeocodeResult {
  lat: number;
  lng: number;
  displayName: string;
  source: 'nominatim' | 'service_area';
  fromCache: boolean;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_REQUEST_INTERVAL_MS = 1100;
const memCache = new Map<string, { at: number; item: GeocodeResult }>();
let lastNetworkCallAt = 0;

function cacheKey(query: string): string {
  return `mk:geo:bd:${query.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

function readCache(key: string): GeocodeResult | null {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.at < CACHE_TTL_MS) {
    return { ...mem.item, fromCache: true };
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as { at: number; item: GeocodeResult };
        if (Date.now() - parsed.at < CACHE_TTL_MS && typeof parsed.item?.lat === 'number') {
          return { ...parsed.item, fromCache: true };
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCache(key: string, item: GeocodeResult) {
  const entry = { at: Date.now(), item };
  memCache.set(key, entry);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(entry));
    }
  } catch {
    // ignore quota errors
  }
}

export function clearGeocodeCache() {
  memCache.clear();
  lastNetworkCallAt = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k?.startsWith('mk:geo:')) localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function resetGeocodeRateLimitForTests() {
  lastNetworkCallAt = 0;
}

function matchLocalServiceArea(query: string, areas: AreaCentroid[]): GeocodeResult | null {
  const normQ = query.trim().toLowerCase();
  if (!normQ) return null;
  const parts = normQ.split(/[\s,]+/).filter((w) => w.length >= 3);
  for (const a of areas) {
    if (a.lat == null || a.lng == null) continue;
    const loc = a.locality.toLowerCase();
    const dist = a.district.toLowerCase();
    if (normQ.includes(loc) || parts.some((p) => loc.startsWith(p) || p === dist)) {
      return {
        lat: a.lat,
        lng: a.lng,
        displayName: `${a.locality}, ${a.district}, Bangladesh`,
        source: 'service_area',
        fromCache: false,
      };
    }
  }
  return null;
}

export async function geocodeAddress(
  rawQuery: string,
  areas: AreaCentroid[] = [],
  fetchImpl: typeof fetch = fetch,
  opts?: { minIntervalMs?: number },
): Promise<GeocodeResult | null> {
  const cleaned = rawQuery.trim();
  if (cleaned.length < 2) {
    throw new Error('Enter at least 2 characters for an address or area search.');
  }

  const key = cacheKey(cleaned);
  const cached = readCache(key);
  if (cached) return cached;

  const minInterval = opts?.minIntervalMs ?? MIN_REQUEST_INTERVAL_MS;
  const elapsed = Date.now() - lastNetworkCallAt;
  if (elapsed < minInterval && lastNetworkCallAt > 0) {
    await new Promise((r) => setTimeout(r, minInterval - elapsed));
  }
  lastNetworkCallAt = Date.now();

  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=bd&addressdetails=1&limit=3&q=` +
    encodeURIComponent(cleaned);

  try {
    const headers: Record<string, string> = {
      'Accept-Language': 'en',
    };
    if (typeof window === 'undefined') {
      headers['User-Agent'] = 'MedicineKhoj/1.0 (https://medicinekhoj.app)';
    }

    const res = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(9000),
    });

    if (!res.ok) {
      if (res.status === 429) {
        const localHit = matchLocalServiceArea(cleaned, areas);
        if (localHit) return localHit;
        throw new Error('OpenStreetMap Nominatim rate limit reached. Please wait a couple of seconds and retry.');
      }
      throw new Error(`Geocoding service returned HTTP ${res.status}`);
    }

    const hits = (await res.json()) as { lat?: string; lon?: string; display_name?: string }[];
    const first = hits?.[0];
    if (first && first.lat && first.lon) {
      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const item: GeocodeResult = {
          lat,
          lng,
          displayName: first.display_name || cleaned,
          source: 'nominatim',
          fromCache: false,
        };
        writeCache(key, item);
        return item;
      }
    }

    // Fallback to known seeded locality centroid if Nominatim returned 0 results (e.g. concise Bangladesh area name)
    return matchLocalServiceArea(cleaned, areas);
  } catch (err) {
    const localHit = matchLocalServiceArea(cleaned, areas);
    if (localHit) return localHit;
    if ((err as Error).name === 'TimeoutError' || /timeout|aborted/i.test((err as Error).message)) {
      throw new Error('Address lookup timed out. Select a Division/District/Area from the list or retry.', {
        cause: err,
      });
    }
    throw err;
  }
}

/**
 * Policy-compliant OpenStreetMap Nominatim bounded pharmacy search fallback when all Overpass mirrors
 * are busy/timed out. Queries only `[amenity=pharmacy]` inside the bounded box (`bounded=1`) and
 * returns unverified real OSM coordinates and street addresses.
 */
export async function fetchNominatimBoundedPharmacies(
  center: { lat: number; lng: number },
  bbox: [number, number, number, number],
  haversineKmFn: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number,
  maxRadiusKm: number,
  fetchImpl: typeof fetch = fetch,
) {
  const [s, w, n, e] = bbox;
  const elapsed = Date.now() - lastNetworkCallAt;
  if (elapsed < MIN_REQUEST_INTERVAL_MS && lastNetworkCallAt > 0) {
    await new Promise((r) => setTimeout(r, MIN_REQUEST_INTERVAL_MS - elapsed));
  }
  lastNetworkCallAt = Date.now();

  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&amenity=pharmacy&addressdetails=1&bounded=1&limit=40&viewbox=` +
    `${w},${n},${e},${s}`;

  const headers: Record<string, string> = { 'Accept-Language': 'en' };
  if (typeof window === 'undefined') {
    headers['User-Agent'] = 'MedicineKhoj/1.0 (https://medicinekhoj.app)';
  }
  const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`Nominatim pharmacy search returned HTTP ${res.status}`);
  const rows = (await res.json()) as {
    osm_type?: string;
    osm_id?: number;
    lat?: string;
    lon?: string;
    name?: string;
    display_name?: string;
    address?: Record<string, string>;
  }[];

  const out: {
    id: string;
    osmUrl: string;
    name: string;
    nameBn: string | null;
    address: string | null;
    phone: string | null;
    openingHours: string | null;
    lat: number;
    lng: number;
    distanceKm: number;
  }[] = [];

  for (const r of rows ?? []) {
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const distanceKm = haversineKmFn(center, { lat, lng });
    if (distanceKm > maxRadiusKm) continue;
    const type = r.osm_type === 'way' || r.osm_type === 'relation' ? r.osm_type : 'node';
    const osmId = r.osm_id ?? Math.round(lat * 1e6);
    const cleanName = (r.name || r.display_name?.split(',')[0] || '').trim() || 'Unnamed Pharmacy (OpenStreetMap)';
    out.push({
      id: `nom-${type}-${osmId}`,
      osmUrl: `https://www.openstreetmap.org/${type}/${osmId}`,
      name: cleanName,
      nameBn: null,
      address: r.display_name || null,
      phone: null,
      openingHours: null,
      lat,
      lng,
      distanceKm,
    });
  }
  return out.sort((a, b) => a.distanceKm - b.distanceKm);
}
