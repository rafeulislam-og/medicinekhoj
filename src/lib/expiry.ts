/**
 * Pure personal medicine cabinet expiry calculations, calendar-date validation,
 * OCR batch/expiry extraction, sorting/filtering, and monthly grouping helpers.
 * All expiry calculations treat expiry dates strictly as YYYY-MM-DD calendar dates
 * evaluated against the user's configured timezone (defaulting to Asia/Dhaka) to prevent
 * UTC midnight shift bugs.
 */
import { ymdInTimeZone } from './schedule';

export const DEFAULT_EXPIRY_TIMEZONE = 'Asia/Dhaka';
export const EXPIRY_THRESHOLDS = [7, 14, 30, 60, 90] as const;

export type ExpiryStatus = 'expired' | 'expiring' | 'valid';

export interface InventoryItem {
  id: string;
  user_id?: string;
  user_medicine_id: string;
  brand_name?: string | null;
  generic_name?: string | null;
  strength?: string | null;
  dosage_form?: string | null;
  batch_no: string | null;
  expiry_date: string;
  quantity: number;
  unit: string;
  storage_location?: string | null;
  purchase_date?: string | null;
  notes?: string | null;
  image_path?: string | null;
  archived?: boolean;
  archived_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const pad2 = (n: number) => String(n).padStart(2, '0');

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/** Validates real YYYY-MM-DD calendar dates cleanly (rejecting 2026-02-30, 2026-13-01, malformed strings). */
export function isValidCalendarDate(ymdStr: string): boolean {
  const m = ymdStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const maxD = daysInMonth(y, mo);
  return d <= maxD;
}

/** Difference in whole calendar days (`toYmd - fromYmd`) without local/UTC time-of-day shifts. */
export function calendarDaysBetween(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm, td] = toYmd.split('-').map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86400000);
}

/** Evaluates expiry status on pure calendar dates anchored to the user's configured timezone (Asia/Dhaka default). */
export function expiryStatusInTimeZone(
  expiryYmd: string,
  now: Date = new Date(),
  thresholdDays = 30,
  timeZone = DEFAULT_EXPIRY_TIMEZONE,
): { state: ExpiryStatus; days: number; todayYmd: string } {
  const todayYmd = ymdInTimeZone(now, timeZone || DEFAULT_EXPIRY_TIMEZONE);
  const days = calendarDaysBetween(todayYmd, expiryYmd);
  const state: ExpiryStatus = days < 0 ? 'expired' : days <= thresholdDays ? 'expiring' : 'valid';
  return { state, days, todayYmd };
}

export interface OcrExpiryBatchResult {
  expiryDate: string | null;
  monthOnly: boolean;
  batchNo: string | null;
}

/**
 * Extracts best-effort batch number and expiry date candidate from package OCR text.
 * Never fabricates or assumes a date if none is clearly readable (returns `expiryDate: null`).
 */
export function extractExpiryAndBatch(ocrText: string): OcrExpiryBatchResult {
  const cleaned = ocrText.trim();
  if (!cleaned) return { expiryDate: null, monthOnly: false, batchNo: null };

  let batchNo: string | null = null;
  const batchMatch = cleaned.match(
    /\b(?:batch(?:\s*no\.?)?|b\.?\s*no\.?|b\/n|lot(?:\s*no\.?)?)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/-]{1,20})/i,
  );
  if (batchMatch) batchNo = batchMatch[1].trim();

  // Prioritize lines mentioning EXP / Expiry / Use by / Best before / মেয়াদ, then fallback to labeled date lines
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const priorityLines = [
    ...lines.filter((l) => /\b(?:exp|expiry|expires|use\s*by|best\s*before)\b|মেয়াদ/i.test(l)),
    ...lines.filter((l) => !/\b(?:mfg|mfd|manufactured|prod)\b/i.test(l)),
  ];

  for (const line of priorityLines) {
    // 1. YYYY-MM-DD or YYYY/MM/DD
    const iso = line.match(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/);
    if (iso) {
      const candidate = `${iso[1]}-${pad2(Number(iso[2]))}-${pad2(Number(iso[3]))}`;
      if (isValidCalendarDate(candidate)) return { expiryDate: candidate, monthOnly: false, batchNo };
    }

    // 2. DD/MM/YYYY or DD-MM-YYYY
    const dmy = line.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})\b/);
    if (dmy) {
      const candidate = `${dmy[3]}-${pad2(Number(dmy[2]))}-${pad2(Number(dmy[1]))}`;
      if (isValidCalendarDate(candidate)) return { expiryDate: candidate, monthOnly: false, batchNo };
    }

    // 3. MM/YYYY or MM-YY (strictly only on explicit EXP lines to avoid false dates)
    if (/\b(?:exp|expiry|use\s*by|best\s*before)\b|মেয়াদ/i.test(line)) {
      const my4 = line.match(/\b(0?[1-9]|1[0-2])[-/.](20\d{2})\b/);
      if (my4) {
        const y = Number(my4[2]);
        const mo = Number(my4[1]);
        const candidate = `${y}-${pad2(mo)}-${pad2(daysInMonth(y, mo))}`;
        if (isValidCalendarDate(candidate)) return { expiryDate: candidate, monthOnly: true, batchNo };
      }

      const namedMy = line.match(/\b([A-Za-z]{3,9})[-/\s,]+(20\d{2}|[2-4]\d)\b/);
      if (namedMy) {
        const mo = MONTHS[namedMy[1].toLowerCase()];
        if (mo) {
          const yRaw = Number(namedMy[2]);
          const y = yRaw < 100 ? 2000 + yRaw : yRaw;
          const candidate = `${y}-${pad2(mo)}-${pad2(daysInMonth(y, mo))}`;
          if (isValidCalendarDate(candidate)) return { expiryDate: candidate, monthOnly: true, batchNo };
        }
      }
    }
  }

  return { expiryDate: null, monthOnly: false, batchNo };
}

export interface EvaluatedInventory<T extends InventoryItem = InventoryItem> {
  item: T;
  displayName: string;
  state: ExpiryStatus;
  days: number;
}

export function filterAndSortInventory<T extends InventoryItem>(
  rows: T[],
  nameResolver: (item: T) => string,
  opts: {
    now?: Date;
    thresholdDays?: number;
    timeZone?: string;
    query?: string;
    status?: 'all' | ExpiryStatus;
    includeArchived?: boolean;
    sort?: 'nearest' | 'latest' | 'name';
  },
): EvaluatedInventory<T>[] {
  const now = opts.now ?? new Date();
  const threshold = opts.thresholdDays ?? 30;
  const tz = opts.timeZone || DEFAULT_EXPIRY_TIMEZONE;
  const q = (opts.query ?? '').trim().toLowerCase();

  const list = rows
    .filter((item) => Boolean(opts.includeArchived) || !item.archived)
    .map((item) => {
      const displayName = nameResolver(item);
      const { state, days } = expiryStatusInTimeZone(item.expiry_date, now, threshold, tz);
      return { item, displayName, state, days };
    })
    .filter(({ item, displayName, state }) => {
      if (opts.status && opts.status !== 'all' && state !== opts.status) return false;
      if (!q) return true;
      const hay = [
        displayName,
        item.brand_name ?? '',
        item.generic_name ?? '',
        item.strength ?? '',
        item.batch_no ?? '',
        item.storage_location ?? '',
        item.notes ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

  const sort = opts.sort ?? 'nearest';
  return list.sort((a, b) => {
    if (sort === 'name') return a.displayName.localeCompare(b.displayName);
    if (sort === 'latest') return b.item.expiry_date.localeCompare(a.item.expiry_date);
    return a.item.expiry_date.localeCompare(b.item.expiry_date);
  });
}

export function groupInventoryByMonth<T extends InventoryItem>(
  evaluated: EvaluatedInventory<T>[],
): { month: string; entries: EvaluatedInventory<T>[] }[] {
  const map = new Map<string, EvaluatedInventory<T>[]>();
  const sorted = [...evaluated].sort((a, b) => a.item.expiry_date.localeCompare(b.item.expiry_date));
  for (const e of sorted) {
    const key = e.item.expiry_date.slice(0, 7);
    const arr = map.get(key) ?? [];
    arr.push(e);
    map.set(key, arr);
  }
  return [...map.entries()].map(([month, entries]) => ({ month, entries }));
}
