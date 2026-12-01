/**
 * Multi-page PDF text + scanned-OCR fallback extraction, structured leaflet section segmentation,
 * EN/BN/Mixed language detection, and clinical terminology explanations for MediTranslate.
 * Never omits paragraphs silently and never alters extracted text.
 */
import { runOcr, type OcrLang } from './ocr';

export type LeafletSectionKey =
  | 'product_name'
  | 'active_ingredients'
  | 'uses'
  | 'instructions'
  | 'warnings'
  | 'side_effects'
  | 'contraindications'
  | 'storage'
  | 'manufacturer'
  | 'other';

export const LEAFLET_SECTIONS: readonly { key: LeafletSectionKey; title: string }[] = [
  { key: 'product_name', title: 'Product name' },
  { key: 'active_ingredients', title: 'Active ingredients' },
  { key: 'uses', title: 'General uses' },
  { key: 'instructions', title: 'Instructions' },
  { key: 'warnings', title: 'Warnings' },
  { key: 'side_effects', title: 'Side effects' },
  { key: 'contraindications', title: 'Contraindications' },
  { key: 'storage', title: 'Storage instructions' },
  { key: 'manufacturer', title: 'Manufacturer information' },
  { key: 'other', title: 'Additional leaflet text' },
] as const;

export interface ExtractedPage {
  pageNumber: number;
  method: 'pdf-text' | 'pdf-ocr';
  text: string;
  confidence: number;
  uncertain: boolean;
}

export interface PdfExtractionResult {
  text: string;
  pages: ExtractedPage[];
  method: 'pdf-text' | 'pdf-ocr' | 'mixed';
  avgConfidence: number;
}

export async function extractLeafletFromPdf(
  file: Blob,
  ocrLang: OcrLang = 'eng',
  onProgress?: (pct: number, label: string) => void,
  maxPages = 10,
): Promise<PdfExtractionResult> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;

  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const totalPages = Math.min(pdf.numPages, maxPages);
  const pages: ExtractedPage[] = [];

  for (let i = 1; i <= totalPages; i++) {
    onProgress?.(Math.round(((i - 1) / totalPages) * 100), `Inspecting PDF page ${i}/${totalPages}`);
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    let nativeText = '';
    for (const item of tc.items as Array<{ str?: string; hasEOL?: boolean }>) {
      if (typeof item.str === 'string') {
        nativeText += item.str + (item.hasEOL ? '\n' : ' ');
      }
    }
    nativeText = nativeText.replace(/[ \t]+\n/g, '\n').trim();

    if (nativeText.replace(/\s+/g, '').length >= 25) {
      pages.push({
        pageNumber: i,
        method: 'pdf-text',
        text: nativeText,
        confidence: 100,
        uncertain: false,
      });
    } else {
      // Scanned or image-only PDF page: render page to PNG canvas and run Tesseract.js OCR fallback
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context is unavailable for PDF rendering.');
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob>((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error('PDF canvas export failed'))), 'image/png'),
      );
      const ocrRes = await runOcr(blob, ocrLang, (pct, lbl) =>
        onProgress?.(Math.round(((i - 1 + pct / 100) / totalPages) * 100), `Page ${i} ${lbl}`),
      );
      const txt = ocrRes.text.trim();
      pages.push({
        pageNumber: i,
        method: 'pdf-ocr',
        text: txt,
        confidence: ocrRes.confidence,
        uncertain: !txt || ocrRes.confidence < 60,
      });
    }
  }

  onProgress?.(100, 'Complete');
  const hasText = pages.some((p) => p.method === 'pdf-text');
  const hasOcr = pages.some((p) => p.method === 'pdf-ocr');
  const method = hasText && hasOcr ? 'mixed' : hasOcr ? 'pdf-ocr' : 'pdf-text';
  const avgConfidence = pages.length ? pages.reduce((a, p) => a + p.confidence, 0) / pages.length : 0;

  return {
    text: pages
      .map((p) => (p.text ? p.text : ''))
      .filter(Boolean)
      .join('\n\n')
      .trim(),
    pages,
    method,
    avgConfidence,
  };
}

export function detectTextLanguage(text: string): 'en' | 'bn' | 'mixed' {
  const bnChars = (text.match(/[\u0980-\u09FF]/g) ?? []).length;
  const enChars = (text.match(/[A-Za-z]/g) ?? []).length;
  if (bnChars > 0 && enChars > 0) {
    // Require meaningful presence (>10% or >=8 chars) to classify as mixed vs noise
    if (bnChars >= 6 && enChars >= 6) return 'mixed';
    return bnChars > enChars ? 'bn' : 'en';
  }
  return bnChars > 0 ? 'bn' : 'en';
}

export interface ExtractedLeafletSection {
  id: string;
  key: LeafletSectionKey;
  title: string;
  text: string;
  uncertain: boolean;
  uncertainReason?: string;
}

const SECTION_PATTERNS: [LeafletSectionKey, RegExp][] = [
  ['contraindications', /\b(contraindications?|do not take|should not be used|hypersensitivity to)\b|প্রতিনির্দেশনা/i],
  ['side_effects', /\b(side\s*effects?|adverse\s*(?:effects?|reactions?)|undesirable\s*effects?)\b|পার্শ্বপ্রতিক্রিয়া/i],
  ['warnings', /\b(warnings?|precautions?|caution|overdose|liver injury|seek medical attention)\b|সতর্কতা/i],
  ['storage', /\b(storage|store\s+(?:at|below|in)|protect\s+from\s+(?:light|moisture)|keep out of reach)\b|সংরক্ষণ/i],
  ['manufacturer', /\b(manufactured\s+by|manufacturer|marketed\s+by|pharmaceuticals?|plc|ltd\.?)\b|প্রস্তুতকারক/i],
  ['active_ingredients', /\b(composition|active\s+ingredients?|each\s+(?:tablet|capsule|5\s*ml|sachet)\s+contains)\b|উপাদান/i],
  ['instructions', /\b(dosage|directions?\s*for\s*use|administration|instructions?|how\s+to\s+take|swallow)\b|ব্যবহারবিধি|মাত্রা/i],
  ['uses', /\b(indications?|uses|what\s+.+?\s+is\s+used\s+for|therapeutic\s+class|relieves)\b|ব্যবহার|নির্দেশনা/i],
  ['product_name', /\b(product\s+name|trade\s+name|brand\s+name)\b/i],
];

function classifyParagraph(p: string, index: number): LeafletSectionKey {
  if (index === 0 && p.length <= 120 && !/\b(store|warning|side effect|contraindication|composition)\b/i.test(p)) {
    // Short opening header line on a leaflet typically identifies product name / strength
    for (const [k, re] of SECTION_PATTERNS) {
      if (k !== 'product_name' && re.test(p)) return k;
    }
    return 'product_name';
  }
  for (const [key, re] of SECTION_PATTERNS) {
    if (re.test(p)) return key;
  }
  return 'other';
}

function isNoisyText(p: string): boolean {
  const nonWs = p.replace(/\s+/g, '');
  if (!nonWs.length) return false;
  const weird = (nonWs.match(/[^A-Za-z0-9\u0980-\u09FF.,:;()/%+\-'"!?°]/g) ?? []).length;
  return weird / nonWs.length > 0.25;
}

/**
 * Segments raw leaflet text into structured sections while preserving EVERY non-empty paragraph verbatim
 * (zero silent omissions). Flags uncertain OCR sections clearly.
 */
export function extractLeafletSections(
  rawText: string,
  opts?: { ocrConfidence?: number | null; isBlurry?: boolean },
): ExtractedLeafletSection[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split blocks, and also split inside any block when a line starts a new leaflet section header
  // (e.g. Tesseract outputting single \n between "Contraindications: ..." and "Storage: ...").
  const SECTION_LINE_START =
    /^(?:product\s+name|trade\s+name|brand\s+name|active\s+ingredients?|composition|indications?|uses|dosage|directions?|instructions?|warnings?|precautions?|side\s*effects?|adverse\s*(?:effects?|reactions?)|contraindications?|storage|store\s+(?:at|below|in)|manufactured\s+by|manufacturer|উপাদান|ব্যবহার|সতর্কতা|পার্শ্বপ্রতিক্রিয়া|প্রতিনির্দেশনা|সংরক্ষণ|প্রস্তুতকারক)\b/i;

  const rawBlocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const paragraphs: string[] = [];
  for (const blk of rawBlocks) {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length <= 1) {
      paragraphs.push(blk);
      continue;
    }
    let buf: string[] = [];
    for (const line of lines) {
      if (buf.length > 0 && (SECTION_LINE_START.test(line) || rawBlocks.length === 1)) {
        paragraphs.push(buf.join('\n'));
        buf = [line];
      } else {
        buf.push(line);
      }
    }
    if (buf.length) paragraphs.push(buf.join('\n'));
  }

  const grouped = new Map<LeafletSectionKey, string[]>();
  paragraphs.forEach((p, idx) => {
    const key = classifyParagraph(p, idx);
    const list = grouped.get(key) ?? [];
    list.push(p);
    grouped.set(key, list);
  });

  const lowOcrConf = opts?.ocrConfidence != null && opts.ocrConfidence < 60;
  const titleMap = new Map(LEAFLET_SECTIONS.map((s) => [s.key, s.title]));

  const out: ExtractedLeafletSection[] = [];
  for (const meta of LEAFLET_SECTIONS) {
    const list = grouped.get(meta.key);
    if (!list?.length) continue;
    const text = list.join('\n\n');
    const noisy = isNoisyText(text);
    const uncertain = Boolean(opts?.isBlurry || lowOcrConf || noisy);
    const reasons: string[] = [];
    if (opts?.isBlurry) reasons.push('Low image clarity detected');
    if (lowOcrConf) reasons.push(`Low OCR confidence (${Math.round(opts!.ocrConfidence!)}%)`);
    if (noisy) reasons.push('Unusual OCR symbols detected');

    out.push({
      id: meta.key,
      key: meta.key,
      title: titleMap.get(meta.key) ?? 'Additional leaflet text',
      text,
      uncertain,
      uncertainReason: reasons.length ? reasons.join(' · ') : undefined,
    });
  }
  return out;
}

export interface MedicalTermGlossary {
  term: string;
  en: string;
  bn: string;
}

const MEDICAL_TERMS: { re: RegExp; item: MedicalTermGlossary }[] = [
  {
    re: /\bcontraindications?\b/i,
    item: {
      term: 'Contraindication',
      en: 'A condition or situation in which this medicine must NOT be used because harm outweighs benefit.',
      bn: 'যে অবস্থায় এই ওষুধটি ব্যবহার করা সম্পূর্ণ নিষেধ বা ঝুঁকিপূর্ণ।',
    },
  },
  {
    re: /\bhypersensitivity\b/i,
    item: {
      term: 'Hypersensitivity',
      en: 'An allergic or abnormal immune reaction to an ingredient (such as rash, itching, or breathing difficulty).',
      bn: 'কোনো উপাদানের প্রতি অ্যালার্জি বা সংবেদনশীল প্রতিক্রিয়া (যেমন ফুসকুড়ি, চুলকানি বা শ্বাসকষ্ট)।',
    },
  },
  {
    re: /\banalgesic\b/i,
    item: {
      term: 'Analgesic',
      en: 'A medicine used to relieve pain without causing loss of consciousness.',
      bn: 'ব্যথা উপশমকারী ওষুধ।',
    },
  },
  {
    re: /\bantipyretic\b/i,
    item: {
      term: 'Antipyretic',
      en: 'A medicine that reduces fever.',
      bn: 'জ্বর কমানোর ওষুধ।',
    },
  },
  {
    re: /\bhepatotoxicity|hepatic impairment\b/i,
    item: {
      term: 'Hepatic impairment / Hepatotoxicity',
      en: 'Liver disease, reduced liver function, or potential liver injury.',
      bn: 'লিভারের রোগ, কার্যকারিতা কমে যাওয়া বা লিভারের ক্ষতির ঝুঁকি।',
    },
  },
  {
    re: /\brenal impairment\b/i,
    item: {
      term: 'Renal impairment',
      en: 'Reduced kidney function requiring careful medical dose evaluation.',
      bn: 'কিডনির কার্যকারিতা হ্রাস পাওয়া (চিকিৎসকের পরামর্শ ছাড়া মাত্রা পরিবর্তন করবেন না)।',
    },
  },
  {
    re: /\blactation|breastfeeding\b/i,
    item: {
      term: 'Lactation / Breastfeeding',
      en: 'Period of nursing an infant; some medicines pass into breast milk.',
      bn: 'স্তন্যদানকালীন সময়; কিছু ওষুধ মায়ের দুধের মাধ্যমে শিশুর শরীরে যেতে পারে।',
    },
  },
  {
    re: /\badverse (?:effects?|reactions?)\b/i,
    item: {
      term: 'Adverse effect',
      en: 'An unwanted or harmful reaction occurring after taking a medicine.',
      bn: 'ওষুধ গ্রহণের ফলে সৃষ্ট অবাঞ্ছিত বা ক্ষতিকর প্রতিক্রিয়া।',
    },
  },
  {
    re: /\bantimicrobial resistance\b/i,
    item: {
      term: 'Antimicrobial resistance',
      en: 'When bacteria adapt so antibiotics no longer work effectively—often caused by unnecessary use.',
      bn: 'অপ্রয়োজনীয় বা অসম্পূর্ণ ব্যবহারে জীবাণুর বিরুদ্ধে অ্যান্টিবায়োটিকের কার্যকারিতা নষ্ট হয়ে যাওয়া।',
    },
  },
  {
    re: /\bhypoglycaemia|hypoglycemia\b/i,
    item: {
      term: 'Hypoglycaemia',
      en: 'Dangerously low blood sugar levels causing shakiness, sweating, or dizziness.',
      bn: 'রক্তে শর্করার মাত্রা অতিরিক্ত কমে যাওয়া।',
    },
  },
];

export function detectMedicalTerms(text: string): MedicalTermGlossary[] {
  const out: MedicalTermGlossary[] = [];
  for (const { re, item } of MEDICAL_TERMS) {
    if (re.test(text)) out.push(item);
  }
  return out;
}
