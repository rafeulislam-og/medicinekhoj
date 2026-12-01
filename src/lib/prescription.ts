/**
 * Pure prescription OCR draft parsing, search/filtering, and storage-path safety helpers for MediScript.
 * Extracted values are presented ONLY as an editable draft requiring user confirmation before saving.
 */

export interface ParsedRxItem {
  medicine_text: string;
  strength: string | null;
  note: string;
}

export interface ParsedPrescriptionDraft {
  doctorName: string;
  prescribedOn: string;
  items: ParsedRxItem[];
}

export interface RxRecordLike {
  id: string;
  doctor_name: string | null;
  prescribed_on: string | null;
  file_path: string | null;
  ocr_text: string | null;
  notes: string | null;
  created_at: string;
}

export interface RxItemLike {
  id: string;
  prescription_id: string;
  medicine_text: string;
  medicine_id: string | null;
  note?: string | null;
}

const MONTHS: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const pad2 = (n: number) => String(n).padStart(2, '0');

function normalizeDateCandidate(raw: string): string | null {
  const iso = raw.match(/\b(20\d{2}|19\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  if (iso) {
    return `${iso[1]}-${pad2(Number(iso[2]))}-${pad2(Number(iso[3]))}`;
  }
  const dmy = raw.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2}|19\d{2})\b/);
  if (dmy) {
    return `${dmy[3]}-${pad2(Number(dmy[2]))}-${pad2(Number(dmy[1]))}`;
  }
  const named = raw.match(
    /\b(0?[1-9]|[12]\d|3[01])\s+([A-Za-z]{3,9})[,\s]+(20\d{2}|19\d{2})\b/,
  );
  if (named) {
    const mon = MONTHS[named[2].toLowerCase()];
    if (mon) return `${named[3]}-${mon}-${pad2(Number(named[1]))}`;
  }
  return null;
}

const MED_PREFIX_RE = /^(?:rx\s*[:.]?\s*)?(?:\d+[.)]\s*)?(?:tab\.?|tablet|cap\.?|capsule|syp\.?|syrup|susp\.?|suspension|inj\.?|injection|drops?|cream|oint\.?|gel|ors)\b/i;
const STRENGTH_RE = /\b\d+(?:\.\d+)?\s*(?:mg|mcg|µg|ug|g|ml|iu|%)(?:\s*\/\s*\d*\s*ml)?\b/i;
const INSTR_RE = /(\b\d\s*\+\s*\d\s*\+\s*\d\b|\b(?:once|twice|thrice)\s+daily\b|\b(?:od|bd|tds|qid|hs|prn|sos)\b|\b(?:before|after)\s+(?:meal|meals|food|breakfast|dinner|lunch)\b|\bfor\s+\d+\s+(?:days?|weeks?|months?)\b|\b(?:খাবার\s*(?:আগে|পর|পরে)|সকালে|রাতে|দুপুরে|দিনে\s*[০-৯0-9]+\s*বার)[^,;]*)/gi;

export function parsePrescriptionDraft(ocrText: string): ParsedPrescriptionDraft {
  const lines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let doctorName = '';
  let prescribedOn = '';
  const items: ParsedRxItem[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    if (!doctorName) {
      const docMatch = line.match(
        /(?:^|\b)((?:Prof\.?\s*)?Dr\.?\s+[A-Z][A-Za-z.\s-]{2,45}|(?:অধ্যাপক\s*)?(?:ডাঃ|ডা\.)\s*[^\n,;]{2,45})/,
      );
      if (docMatch) {
        doctorName = docMatch[1].replace(/\s+/g, ' ').trim();
      }
    }

    if (!prescribedOn) {
      const d = normalizeDateCandidate(line);
      if (d) prescribedOn = d;
    }

    // Skip doctor header / address / phone lines when looking for medicines
    if (/(?:^|\b)(?:dr\.?|prof\.?|mbbs|fcps|md|ms|chamber|hospital|clinic|phone|mobile|tel|ডাঃ|ডা\.|চেম্বার)\b/i.test(line)) {
      if (!MED_PREFIX_RE.test(line)) continue;
    }

    const looksLikeMed = MED_PREFIX_RE.test(line) || (STRENGTH_RE.test(line) && !/^age\b|^wt\b|^bp\b/i.test(line));
    if (!looksLikeMed) continue;

    const cleanedLine = line.replace(/^\d+[.)]\s*/, '').replace(/^rx\s*[:.]?\s*/i, '').trim();
    const instrMatches = [...cleanedLine.matchAll(INSTR_RE)].map((m) => m[0].trim());
    const note = [...new Set(instrMatches)].join('; ');

    let medName = cleanedLine;
    for (const part of instrMatches) {
      medName = medName.replace(part, ' ');
    }
    medName = medName.replace(/[—–|-]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
    if (!medName) continue;

    const strMatch = medName.match(STRENGTH_RE);
    const dedupe = medName.toLowerCase();
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    items.push({
      medicine_text: medName,
      strength: strMatch ? strMatch[0].replace(/\s+/g, ' ').trim() : null,
      note,
    });
  }

  return { doctorName, prescribedOn, items };
}

export function filterPrescriptions<T extends RxRecordLike>(
  rxList: T[],
  items: RxItemLike[],
  filters: { q?: string; dateFrom?: string; dateTo?: string },
): T[] {
  const q = (filters.q ?? '').trim().toLowerCase();
  const from = filters.dateFrom?.trim() ?? '';
  const to = filters.dateTo?.trim() ?? '';

  const itemsByRx = new Map<string, RxItemLike[]>();
  for (const item of items) {
    const arr = itemsByRx.get(item.prescription_id) ?? [];
    arr.push(item);
    itemsByRx.set(item.prescription_id, arr);
  }

  return rxList.filter((r) => {
    const rxDate = r.prescribed_on || r.created_at.slice(0, 10);
    if (from && rxDate < from) return false;
    if (to && rxDate > to) return false;
    if (!q) return true;

    const rxItems = itemsByRx.get(r.id) ?? [];
    const haystack = [
      r.doctor_name ?? '',
      r.notes ?? '',
      r.ocr_text ?? '',
      r.prescribed_on ?? '',
      ...rxItems.map((i) => `${i.medicine_text} ${i.note ?? ''}`),
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(q);
  });
}

export function isValidUserStoragePath(path: string, userId: string): boolean {
  if (!path || !userId) return false;
  if (path.includes('..') || path.includes('\\')) return false;
  return path.startsWith(`${userId}/`) && path.length > userId.length + 1;
}
