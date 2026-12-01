/** Reminder schedule maths, timezone-aware occurrences, quiet hours & expiry status. Pure functions (unit tested). */
export interface ScheduleLike {
  id: string;
  times: string[];
  days_of_week: number[];
  start_date: string;
  end_date: string | null;
  refill_on: string | null;
  active: boolean;
}
export type DoseStatus = 'pending' | 'taken' | 'skipped' | 'missed';

export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseYmd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function validTime(t: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

/** Dose times for a calendar day, as Dates (device local timezone). */
export function occurrencesOn(s: ScheduleLike, day: Date): Date[] {
  if (!s.active) return [];
  const key = ymd(day);
  if (key < s.start_date || (s.end_date && key > s.end_date)) return [];
  if (!s.days_of_week.includes(day.getDay())) return [];
  return s.times
    .filter(validTime)
    .sort()
    .map((t) => {
      const [h, m] = t.split(':').map(Number);
      return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
    });
}

export const MISSED_AFTER_MIN = 120;
/** A pending dose becomes 'missed' if it is >2h overdue. */
export function effectiveStatus(logged: DoseStatus | undefined, due: Date, now: Date): DoseStatus {
  if (logged && logged !== 'pending') return logged;
  return now.getTime() - due.getTime() > MISSED_AFTER_MIN * 60000 ? 'missed' : 'pending';
}

export function isDueNow(due: Date, now: Date, windowMin = 1) {
  const diff = (now.getTime() - due.getTime()) / 60000;
  return diff >= 0 && diff < windowMin;
}

export function refillStatus(s: ScheduleLike, today: Date, warnDays = 3): 'none' | 'soon' | 'due' {
  if (!s.refill_on) return 'none';
  const d = Math.floor((parseYmd(s.refill_on).getTime() - parseYmd(ymd(today)).getTime()) / 86400000);
  return d <= 0 ? 'due' : d <= warnDays ? 'soon' : 'none';
}

export type ExpiryState = 'expired' | 'expiring' | 'ok';
export function expiryInfo(expiry: string, today: Date, warnDays = 30): { state: ExpiryState; days: number } {
  const days = Math.round((parseYmd(expiry).getTime() - parseYmd(ymd(today)).getTime()) / 86400000);
  return { state: days < 0 ? 'expired' : days <= warnDays ? 'expiring' : 'ok', days };
}

export const COMMON_TIMEZONES = [
  'Asia/Dhaka',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Dubai',
  'Europe/London',
  'America/New_York',
  'UTC',
] as const;

export function detectTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dhaka';
  } catch {
    return 'Asia/Dhaka';
  }
}

function getZonedParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const map = new Map<string, string>();
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') map.set(part.type, part.value);
  }
  return {
    year: Number(map.get('year')),
    month: Number(map.get('month')),
    day: Number(map.get('day')),
    hour: Number(map.get('hour')),
    minute: Number(map.get('minute')),
  };
}

export function ymdInTimeZone(date: Date, timeZone = detectTimeZone()): string {
  const p = getZonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function weekdayInTimeZone(ymdStr: string): number {
  const [y, m, d] = ymdStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Converts wall-clock date + HH:mm in `timeZone` into an exact UTC Date instance. */
export function zonedDateTime(ymdStr: string, hhmm: string, timeZone = detectTimeZone()): Date {
  const [y, m, d] = ymdStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const wallTargetMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);

  let guessMs = wallTargetMs;
  for (let i = 0; i < 2; i++) {
    const zp = getZonedParts(new Date(guessMs), timeZone);
    const observedWallMs = Date.UTC(zp.year, zp.month - 1, zp.day, zp.hour, zp.minute, 0, 0);
    const diff = wallTargetMs - observedWallMs;
    if (diff === 0) break;
    guessMs += diff;
  }
  return new Date(guessMs);
}

export function occurrencesOnInTimeZone(
  s: ScheduleLike,
  ymdStr: string,
  timeZone = detectTimeZone(),
): Date[] {
  if (!s.active) return [];
  if (ymdStr < s.start_date || (s.end_date && ymdStr > s.end_date)) return [];
  if (!s.days_of_week.includes(weekdayInTimeZone(ymdStr))) return [];
  return s.times
    .filter(validTime)
    .sort()
    .map((t) => zonedDateTime(ymdStr, t, timeZone));
}

export function formatTimeInZone(date: Date, timeZone = detectTimeZone()): string {
  return date.toLocaleTimeString([], { timeZone, hour: '2-digit', minute: '2-digit' });
}

export function buildCalendarDays(anchor: Date, count = 14, timeZone = detectTimeZone()): string[] {
  const startYmd = ymdInTimeZone(anchor, timeZone);
  const [y, m, d] = startYmd.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    out.push(
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`,
    );
  }
  return out;
}

export function isInQuietHours(
  now: Date,
  quietStart: string,
  quietEnd: string,
  timeZone = detectTimeZone(),
): boolean {
  if (!validTime(quietStart) || !validTime(quietEnd) || quietStart === quietEnd) return false;
  const p = getZonedParts(now, timeZone);
  const cur = p.hour * 60 + p.minute;
  const [sh, sm] = quietStart.split(':').map(Number);
  const [eh, em] = quietEnd.split(':').map(Number);
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  return startMin < endMin ? cur >= startMin && cur < endMin : cur >= startMin || cur < endMin;
}

export function adherenceSummary(logs: { status: DoseStatus }[]) {
  let taken = 0;
  let skipped = 0;
  let missed = 0;
  for (const l of logs) {
    if (l.status === 'taken') taken++;
    else if (l.status === 'skipped') skipped++;
    else if (l.status === 'missed') missed++;
  }
  const decided = taken + skipped + missed;
  const ratePct = decided ? Math.round((taken / decided) * 100) : null;
  return { taken, skipped, missed, decided, ratePct };
}
