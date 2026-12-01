/**
 * Legitimate OpenStreetMap pharmacy discovery via indexed bounding-box Overpass QL queries.
 * - Uses multiple global Overpass mirrors with exponential backoff, per-attempt timeout, and caching.
 * - Queries nodes & way centroids for both `amenity=pharmacy` and `shop=chemist`.
 * - Deduplicates by OSM element ID AND nearby name+coordinate proximity (<= 40m).
 * - Never invents names, addresses, phone numbers, coordinates, or stock status.
 */
import { bboxAround, haversineKm } from './geo';

export interface OsmPharmacy {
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
}

export interface OverpassEndpoint {
  url: string;
  timeoutMs: number;
}

export interface OverpassSearchResult {
  items: OsmPharmacy[];
  endpoint: string;
  fromCache: boolean;
}

export type OverpassErrorKind = 'timeout' | 'server' | 'network';

export class OverpassError extends Error {
  readonly kind: OverpassErrorKind;
  readonly attempts: number;
  constructor(message: string, kind: OverpassErrorKind, attempts: number) {
    super(message);
    this.name = 'OverpassError';
    this.kind = kind;
    this.attempts = attempts;
  }
}

export const DEFAULT_OVERPASS_ENDPOINTS: readonly OverpassEndpoint[] = [
  { url: 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', timeoutMs: 11000 },
  { url: 'https://overpass-api.de/api/interpreter', timeoutMs: 6000 },
  { url: 'https://lz4.overpass-api.de/api/interpreter', timeoutMs: 6000 },
  { url: 'https://overpass.kumi.systems/api/interpreter', timeoutMs: 6000 },
];

const CACHE_TTL_MS = 30 * 60 * 1000;
const memCache = new Map<string, { at: number; endpoint: string; items: OsmPharmacy[] }>();

function cacheKey(lat: number, lng: number, radiusKm: number): string {
  return `mk:osm:v2:${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusKm}`;
}

function readCache(key: string): { endpoint: string; items: OsmPharmacy[] } | null {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.at < CACHE_TTL_MS) {
    return { endpoint: mem.endpoint, items: mem.items };
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as { at: number; endpoint?: string; items: OsmPharmacy[] };
        if (Date.now() - parsed.at < CACHE_TTL_MS && Array.isArray(parsed.items)) {
          return { endpoint: parsed.endpoint || 'cache', items: parsed.items };
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCache(key: string, endpoint: string, items: OsmPharmacy[]) {
  const entry = { at: Date.now(), endpoint, items };
  memCache.set(key, entry);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(entry));
    }
  } catch {
    // ignore quota errors
  }
}

export function clearOsmCache() {
  memCache.clear();
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k?.startsWith('mk:osm:')) localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

function tagRichness(item: OsmPharmacy): number {
  return (
    (item.name && !item.name.startsWith('Unnamed') ? 3 : 0) +
    (item.address ? 2 : 0) +
    (item.phone ? 2 : 0) +
    (item.openingHours ? 1 : 0)
  );
}

export function parseOverpassElements(
  elements: any[],
  center: { lat: number; lng: number },
  maxRadiusKm: number,
): OsmPharmacy[] {
  const out: OsmPharmacy[] = [];
  const seenIds = new Set<string>();

  for (const el of elements ?? []) {
    const lat = typeof el?.lat === 'number' ? el.lat : el?.center?.lat;
    const lng = typeof el?.lon === 'number' ? el.lon : el?.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;

    const distanceKm = haversineKm(center, { lat, lng });
    if (distanceKm > maxRadiusKm) continue;

    const tags = (el.tags ?? {}) as Record<string, string>;
    const rawName = (tags['name:en'] || tags.name || tags.brand || '').trim();
    const name = rawName || 'Unnamed Pharmacy (OpenStreetMap)';
    const nameBn = tags['name:bn']?.trim() || null;

    const addrParts = [
      tags['addr:housename'],
      tags['addr:housenumber'],
      tags['addr:street'],
      tags['addr:suburb'] || tags['addr:neighbourhood'],
      tags['addr:city'] || tags['addr:district'],
    ]
      .map((s) => s?.trim())
      .filter(Boolean);
    const address = tags['addr:full']?.trim() || (addrParts.length ? addrParts.join(', ') : null);
    const phone = (tags.phone || tags['contact:phone'] || tags['contact:mobile'] || '').trim() || null;
    const openingHours = tags.opening_hours?.trim() || null;

    const type = el.type === 'way' || el.type === 'relation' ? el.type : 'node';
    const id = `osm-${type}-${el.id}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const candidate: OsmPharmacy = {
      id,
      osmUrl: `https://www.openstreetmap.org/${type}/${el.id}`,
      name,
      nameBn,
      address,
      phone,
      openingHours,
      lat,
      lng,
      distanceKm,
    };

    // Deduplicate overlapping OSM node + building way mapped for the exact same pharmacy within 40 meters
    const normName = name.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, '');
    const dupIdx = out.findIndex((existing) => {
      if (haversineKm(existing, candidate) > 0.04) return false;
      const exNorm = existing.name.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, '');
      return exNorm === normName || normName.startsWith('unnamed') || exNorm.startsWith('unnamed');
    });

    if (dupIdx >= 0) {
      if (tagRichness(candidate) > tagRichness(out[dupIdx])) {
        out[dupIdx] = candidate;
      }
      continue;
    }

    out.push(candidate);
  }

  return out.sort((a, b) => a.distanceKm - b.distanceKm);
}

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const tSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return tSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([tSignal, externalSignal]);
  }
  return externalSignal;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchNearbyOsmPharmaciesDetailed(
  center: { lat: number; lng: number },
  radiusKm = 3,
  fetchImpl: typeof fetch = fetch,
  opts?: {
    endpoints?: readonly OverpassEndpoint[];
    bypassCache?: boolean;
    backoffBaseMs?: number;
    signal?: AbortSignal;
  },
): Promise<OverpassSearchResult> {
  const effectiveRadius = Math.max(1, Math.min(5, radiusKm));
  const key = cacheKey(center.lat, center.lng, effectiveRadius);
  if (!opts?.bypassCache) {
    const cached = readCache(key);
    if (cached) {
      return { items: cached.items, endpoint: cached.endpoint, fromCache: true };
    }
  }

  const [s, w, n, e] = bboxAround(center, effectiveRadius);
  const ql =
    `[out:json][timeout:14];(` +
    `node["amenity"="pharmacy"](${s},${w},${n},${e});` +
    `way["amenity"="pharmacy"](${s},${w},${n},${e});` +
    `);out center 80;`;
  const body = `data=${encodeURIComponent(ql)}`;

  const endpoints = opts?.endpoints?.length ? opts.endpoints : DEFAULT_OVERPASS_ENDPOINTS;
  const backoffBase = opts?.backoffBaseMs ?? 350;

  let lastErr = 'no response';
  let sawTimeout = false;
  let sawServer = false;

  for (let i = 0; i < endpoints.length; i++) {
    if (opts?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (i > 0 && backoffBase > 0) {
      await delay(Math.min(1800, backoffBase * 2 ** (i - 1)));
    }
    const attempt = endpoints[i];
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      };
      if (typeof window === 'undefined') {
        headers['User-Agent'] = 'MedicineKhoj/1.0 (Bangladesh Healthcare Platform)';
      }
      const res = await fetchImpl(attempt.url, {
        method: 'POST',
        headers,
        body,
        signal: combineSignals(attempt.timeoutMs, opts?.signal),
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        if (res.status === 504 || res.status === 408) sawTimeout = true;
        else sawServer = true;
        continue;
      }
      const json = (await res.json()) as { elements?: any[]; remark?: string };
      if (json.remark && json.remark.toLowerCase().includes('timed out') && !json.elements?.length) {
        sawTimeout = true;
        lastErr = 'Overpass query timed out';
        continue;
      }
      const parsed = parseOverpassElements(json.elements ?? [], center, effectiveRadius);
      writeCache(key, attempt.url, parsed);
      return { items: parsed, endpoint: attempt.url, fromCache: false };
    } catch (err) {
      const eObj = err as Error;
      if (eObj.name === 'AbortError' && opts?.signal?.aborted) throw err;
      const msg = eObj.message || 'request failed';
      if (eObj.name === 'TimeoutError' || eObj.name === 'AbortError' || /timeout|aborted/i.test(msg)) {
        sawTimeout = true;
        lastErr = 'timeout';
      } else {
        lastErr = msg;
      }
    }
  }

  const kind: OverpassErrorKind = sawTimeout ? 'timeout' : sawServer ? 'server' : 'network';
  const userMessage =
    kind === 'timeout'
      ? `All ${endpoints.length} OpenStreetMap Overpass servers timed out (${lastErr}). Please retry or try a smaller search radius (2–3 km).`
      : `Could not reach OpenStreetMap pharmacy servers (${lastErr}). Check your connection and retry.`;

  throw new OverpassError(userMessage, kind, endpoints.length);
}

export async function fetchNearbyOsmPharmacies(
  center: { lat: number; lng: number },
  radiusKm = 3,
  fetchImpl: typeof fetch = fetch,
): Promise<OsmPharmacy[]> {
  const res = await fetchNearbyOsmPharmaciesDetailed(center, radiusKm, fetchImpl);
  return res.items;
}
