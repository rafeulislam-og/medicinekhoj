/**
 * MediLens hybrid OCR client:
 * - Primary cloud path calls MedicineKhoj's Supabase Edge Function (`medilens-ocr`) — never OCR.space directly.
 * - Offline/fallback path runs multi-pass Tesseract.js privately in the browser.
 * - `runOcr()` remains client-side Tesseract.js for prescriptions/leaflets/documents (`MediScript`, `MediExpiry`, `MediTranslate`).
 */
import { createWorker, PSM } from 'tesseract.js';
import type { PreparedOcrBundle } from './imagePrep';
import { resolveSupabaseEnv, supabase } from './supabase';

export type OcrLang = 'eng' | 'ben' | 'eng+ben';
export type OcrEngineMode = 'auto' | 'cloud' | 'browser';
export type OcrEngineUsed = 'ocrspace-edge' | 'tesseract-browser';

export type EdgeOcrFailureCode =
  | 'OCR_NOT_CONFIGURED'
  | 'OCR_QUOTA_EXCEEDED'
  | 'OCR_TIMEOUT'
  | 'OCR_AUTH_ERROR'
  | 'OCR_NETWORK_ERROR'
  | 'OCR_UPSTREAM_ERROR'
  | 'IMAGE_TOO_LARGE'
  | 'INVALID_IMAGE'
  | 'UNKNOWN';

export class EdgeOcrError extends Error {
  readonly code: EdgeOcrFailureCode;
  readonly httpStatus?: number;

  constructor(code: EdgeOcrFailureCode, message: string, httpStatus?: number) {
    super(message);
    this.name = 'EdgeOcrError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface OcrResult {
  text: string;
  confidence: number;
}

export interface OcrPassDetail {
  label: string;
  confidence: number;
  charCount: number;
}

export interface MultiPassOcrResult extends OcrResult {
  selectedPass: string;
  passesRun: OcrPassDetail[];
  engineUsed: OcrEngineUsed;
  fallbackUsed: boolean;
  fallbackReason?: string;
  failureCode?: EdgeOcrFailureCode;
}

export interface EdgeOcrResponse {
  ok: true;
  provider: string;
  engine: string;
  language: OcrLang;
  ocrLanguageParam: string;
  exitCode: number;
  processingMs: number | null;
  text: string;
}

const DEFAULT_EDGE_OCR_TIMEOUT_MS = 18_000;
const EDGE_OCR_FUNCTION_NAME = 'medilens-ocr';

async function pdfToImages(file: Blob, maxPages = 5): Promise<Blob[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: Blob[] = [];
  for (let i = 1; i <= Math.min(pdf.numPages, maxPages); i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
    out.push(
      await new Promise<Blob>((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error('Canvas export failed'))), 'image/png'),
      ),
    );
  }
  return out;
}

export async function runOcr(
  file: File | Blob,
  lang: OcrLang,
  onProgress?: (pct: number, label: string) => void,
): Promise<OcrResult> {
  const images = file.type === 'application/pdf' ? await pdfToImages(file) : [file];
  let page = 0;
  const worker = await createWorker(lang, 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        onProgress?.(Math.round(((page + m.progress) / images.length) * 100), 'Reading text');
      } else {
        onProgress?.(0, m.status);
      }
    },
  });
  try {
    const texts: string[] = [];
    const confs: number[] = [];
    for (; page < images.length; page++) {
      const { data } = await worker.recognize(images[page]);
      texts.push(data.text);
      confs.push(data.confidence);
    }
    return {
      text: texts.join('\n\n').trim(),
      confidence: confs.reduce((a, b) => a + b, 0) / Math.max(1, confs.length),
    };
  } finally {
    await worker.terminate();
  }
}

export function scoreOcrCandidate(text: string, confidence: number): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.match(/[A-Za-z0-9\u0980-\u09FF]{2,}/g) ?? [];
  const alnumChars = (trimmed.match(/[A-Za-z0-9\u0980-\u09FF]/g) ?? []).length;
  const noisyChars = (trimmed.match(/[^A-Za-z0-9\u0980-\u09FF\s.,:+/%()-]/g) ?? []).length;
  const medSignals = (trimmed.match(/\b(mg|ml|mcg|tab(let)?s?|cap(sule)?s?|susp(ension)?|syrup|paracetamol|omeprazole|esomeprazole|pantoprazole|cetirizine|azithromycin|metformin|amlodipine|beximco|square|incepta|renata|healthcare|acme)\b/gi) ?? []).length;

  const noiseRatio = alnumChars > 0 ? noisyChars / Math.max(1, alnumChars + noisyChars) : 1;
  return (
    Math.max(0, confidence) +
    Math.min(20, words.length * 1.4) +
    Math.min(18, medSignals * 6) -
    noiseRatio * 45
  );
}

export function computeCloudOcrConfidence(text: string, isBlurry: boolean, exitCode = 1): number {
  const clean = text.trim();
  if (!clean) return 0;

  const alnumChars = (clean.match(/[A-Za-z0-9\u0980-\u09FF]/g) ?? []).length;
  if (alnumChars < 4) return isBlurry ? 22 : 34;

  const words = clean.match(/[A-Za-z0-9\u0980-\u09FF]{2,}/g) ?? [];
  const noisyChars = (clean.match(/[^A-Za-z0-9\u0980-\u09FF\s.,:+/%()-]/g) ?? []).length;
  const noiseRatio = noisyChars / Math.max(1, alnumChars + noisyChars);
  const medSignals = (
    clean.match(
      /\b(mg|ml|mcg|tab(let)?s?|cap(sule)?s?|susp(ension)?|syrup|paracetamol|omeprazole|esomeprazole|pantoprazole|cetirizine|azithromycin|metformin|amlodipine|napa|ace|seclo|alatrol|sergel|beximco|square|incepta|renata)\b|প্যারাসিটামল|ওমিপ্রাজল|সেটিরিজিন|নাপা|এইস|সেকলো|অ্যালাট্রল/gi,
    ) ?? []
  ).length;

  let conf =
    54 +
    Math.min(20, words.length * 3.5) +
    Math.min(20, medSignals * 7) -
    noiseRatio * 45;

  if (alnumChars < 10) conf = Math.min(conf, 48);
  if (exitCode !== 1) conf = Math.min(conf, 60);
  if (isBlurry) conf = Math.min(conf, 46);

  return Math.max(10, Math.min(96, Math.round(conf * 10) / 10));
}

function classifyHttpError(status: number, bodyCode?: string): EdgeOcrFailureCode {
  if (
    bodyCode === 'OCR_NOT_CONFIGURED' ||
    bodyCode === 'OCR_QUOTA_EXCEEDED' ||
    bodyCode === 'OCR_TIMEOUT' ||
    bodyCode === 'OCR_AUTH_ERROR' ||
    bodyCode === 'OCR_NETWORK_ERROR' ||
    bodyCode === 'OCR_UPSTREAM_ERROR' ||
    bodyCode === 'IMAGE_TOO_LARGE' ||
    bodyCode === 'INVALID_IMAGE'
  ) {
    return bodyCode;
  }
  if (status === 429) return 'OCR_QUOTA_EXCEEDED';
  if (status === 504 || status === 408) return 'OCR_TIMEOUT';
  if (status === 503) return 'OCR_NOT_CONFIGURED';
  if (status === 413) return 'IMAGE_TOO_LARGE';
  if (status === 400) return 'INVALID_IMAGE';
  if (status === 401 || status === 403) return 'OCR_AUTH_ERROR';
  return 'OCR_UPSTREAM_ERROR';
}

function formatFallbackNotice(err: EdgeOcrError): string {
  switch (err.code) {
    case 'OCR_QUOTA_EXCEEDED':
      return 'Cloud OCR rate/quota limit reached — switched to browser Tesseract.js fallback.';
    case 'OCR_TIMEOUT':
      return 'Cloud OCR request timed out — switched to browser Tesseract.js fallback.';
    case 'OCR_NOT_CONFIGURED':
      return 'Cloud OCR edge service unavailable — switched to browser Tesseract.js fallback.';
    case 'OCR_NETWORK_ERROR':
      return 'Network error reaching Cloud OCR — switched to browser Tesseract.js fallback.';
    default:
      return `${err.message} — switched to browser Tesseract.js fallback.`;
  }
}

export interface EdgeOcrCallOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  supabaseEnv?: { url?: string; publishableKey?: string; configured: boolean };
}

/**
 * Calls only the MedicineKhoj Supabase Edge Function (`medilens-ocr`).
 * Never contacts OCR.space directly and never touches secret API keys in the browser.
 */
export async function invokeEdgeOcr(
  imageBlob: Blob,
  lang: OcrLang,
  opts: EdgeOcrCallOptions = {},
): Promise<EdgeOcrResponse> {
  const supa = opts.supabaseEnv ?? resolveSupabaseEnv();
  if (!supa.configured || !supa.url || !supa.publishableKey) {
    throw new EdgeOcrError('OCR_NOT_CONFIGURED', 'Supabase Cloud OCR endpoint is not configured.');
  }

  let bearer = supa.publishableKey;
  if (supabase) {
    const sessionRes = await supabase.auth.getSession().catch(() => null);
    const token = sessionRes?.data?.session?.access_token;
    if (token) bearer = token;
  }

  const ext = imageBlob.type === 'image/jpeg' ? 'jpg' : imageBlob.type === 'image/webp' ? 'webp' : 'png';
  const form = new FormData();
  form.append('file', imageBlob, `medilens-label.${ext}`);
  form.append('language', lang);

  const timeoutMs = opts.timeoutMs ?? DEFAULT_EDGE_OCR_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Cloud OCR request timed out', 'TimeoutError')), timeoutMs);

  let res: Response;
  try {
    const fetcher = opts.fetchImpl ?? fetch;
    res = await fetcher(`${supa.url}/functions/v1/${EDGE_OCR_FUNCTION_NAME}`, {
      method: 'POST',
      headers: {
        apikey: supa.publishableKey,
        Authorization: `Bearer ${bearer}`,
      },
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (
      err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError') ||
      (err instanceof Error && /timeout|abort/i.test(err.name + err.message))
    ) {
      throw new EdgeOcrError('OCR_TIMEOUT', 'Cloud OCR request timed out.', 504);
    }
    throw new EdgeOcrError(
      'OCR_NETWORK_ERROR',
      err instanceof Error && err.message ? err.message : 'Unable to reach Supabase Edge OCR.',
    );
  } finally {
    clearTimeout(timer);
  }

  let payload: Record<string, unknown> | null;
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload || payload.ok !== true) {
    const code = classifyHttpError(res.status, typeof payload?.code === 'string' ? payload.code : undefined);
    const msg =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error.trim()
        : `Cloud OCR returned HTTP ${res.status}.`;
    throw new EdgeOcrError(code, msg, res.status);
  }

  return {
    ok: true,
    provider: typeof payload.provider === 'string' ? payload.provider : 'ocrspace',
    engine: typeof payload.engine === 'string' ? payload.engine : 'OCR.space',
    language: lang,
    ocrLanguageParam: typeof payload.ocrLanguageParam === 'string' ? payload.ocrLanguageParam : lang,
    exitCode: typeof payload.exitCode === 'number' ? payload.exitCode : 1,
    processingMs: typeof payload.processingMs === 'number' ? payload.processingMs : null,
    text: typeof payload.text === 'string' ? payload.text : '',
  };
}

/**
 * Multi-pass client-side Tesseract.js OCR fallback for medicine boxes & blister packs:
 * runs color sparse-text, enhanced grayscale uniform-block, adaptive binary foil pass,
 * and (when bilingual/Bangla is requested) a dedicated Bangla pass without corrupting clean Latin brand text.
 */
export async function runTesseractPackageOcr(
  bundle: PreparedOcrBundle,
  lang: OcrLang,
  onProgress?: (pct: number, label: string) => void,
): Promise<MultiPassOcrResult> {
  const passesRun: OcrPassDetail[] = [];
  const candidates: { label: string; text: string; confidence: number; quality: number }[] = [];

  const getBest = () =>
    candidates.reduce<{ label: string; text: string; confidence: number; quality: number } | null>(
      (acc, cur) => (!acc || cur.quality > acc.quality ? cur : acc),
      null,
    );

  const recordPass = (label: string, text: string, confidence: number) => {
    const cleanText = text.trim();
    const charCount = (cleanText.match(/[A-Za-z0-9\u0980-\u09FF]/g) ?? []).length;
    passesRun.push({ label, confidence: Math.round(confidence * 10) / 10, charCount });
    const quality = scoreOcrCandidate(cleanText, confidence);
    candidates.push({ label, text: cleanText, confidence, quality });
  };

  if (lang !== 'ben') {
    const engWorker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          onProgress?.(Math.round(10 + m.progress * 45), 'OCR pass 1 (Original label)');
        }
      },
    });
    try {
      await engWorker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const p1 = await engWorker.recognize(bundle.colorBlob);
      recordPass('color-sparse', p1.data.text, p1.data.confidence);

      const p1Chars = (p1.data.text.match(/[A-Za-z0-9]/g) ?? []).length;
      if (p1.data.confidence < 82 || p1Chars < 18) {
        onProgress?.(55, 'OCR pass 2 (Enhanced grayscale)');
        await engWorker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        const p2 = await engWorker.recognize(bundle.grayBlob);
        recordPass('enhanced-block', p2.data.text, p2.data.confidence);
      }

      const currentBest = getBest();
      const bestConfAfterP2 = currentBest ? currentBest.confidence : 0;
      const bestCharsAfterP2 = currentBest ? (currentBest.text.match(/[A-Za-z0-9]/g) ?? []).length : 0;
      if (bestConfAfterP2 < 70 || bestCharsAfterP2 < 14) {
        onProgress?.(72, 'OCR pass 3 (Adaptive foil threshold)');
        await engWorker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
        const p3 = await engWorker.recognize(bundle.binaryBlob);
        recordPass('adaptive-binary', p3.data.text, p3.data.confidence);
      }
    } finally {
      await engWorker.terminate();
    }
  }

  let banglaSnippet = '';
  if (lang === 'ben' || lang === 'eng+ben') {
    onProgress?.(lang === 'ben' ? 15 : 84, lang === 'ben' ? 'Reading Bangla label' : 'OCR pass 4 (Bangla script)');
    const benWorker = await createWorker('ben', 1, {
      logger: (m) => {
        if (lang === 'ben' && m.status === 'recognizing text') {
          onProgress?.(Math.round(15 + m.progress * 80), 'Reading Bangla label');
        }
      },
    });
    try {
      await benWorker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const pBen = await benWorker.recognize(bundle.grayBlob);
      const benWords = pBen.data.text.match(/[\u0980-\u09FF]{2,}/g) ?? [];
      if (lang === 'ben') {
        recordPass('bangla-gray', pBen.data.text, pBen.data.confidence);
        if (pBen.data.confidence < 68) {
          const pBenBin = await benWorker.recognize(bundle.binaryBlob);
          recordPass('bangla-adaptive', pBenBin.data.text, pBenBin.data.confidence);
        }
      } else {
        const cleanBenText = benWords.join(' ');
        if (pBen.data.confidence >= 48 && benWords.length >= 2) {
          banglaSnippet = cleanBenText;
          passesRun.push({
            label: 'bangla-supplement',
            confidence: Math.round(pBen.data.confidence * 10) / 10,
            charCount: cleanBenText.length,
          });
        }
      }
    } finally {
      await benWorker.terminate();
    }
  }

  onProgress?.(100, 'Complete');
  const winner = getBest() ?? { label: 'none', text: '', confidence: 0, quality: 0 };
  const mergedText = banglaSnippet && !winner.text.includes(banglaSnippet)
    ? `${winner.text}\n${banglaSnippet}`.trim()
    : winner.text;

  return {
    text: mergedText,
    confidence: Math.max(0, Math.min(100, winner.confidence)),
    selectedPass: winner.label,
    passesRun,
    engineUsed: 'tesseract-browser',
    fallbackUsed: false,
  };
}

export interface PackageOcrOptions extends EdgeOcrCallOptions {
  mode?: OcrEngineMode;
  fallbackRunner?: (
    bundle: PreparedOcrBundle,
    lang: OcrLang,
    onProgress?: (pct: number, label: string) => void,
  ) => Promise<MultiPassOcrResult>;
}

/**
 * Unified MediLens OCR runner:
 * - 'auto' (default): invokes the Supabase Edge Function (`medilens-ocr`) when configured,
 *   and automatically falls back to browser Tesseract.js on quota/timeout/network/upstream failures.
 * - 'cloud': strictly invokes the Supabase Edge Function (throws EdgeOcrError on failure).
 * - 'browser': runs offline multi-pass Tesseract.js directly in the browser.
 */
export async function runPackageOcr(
  bundle: PreparedOcrBundle,
  lang: OcrLang,
  onProgress?: (pct: number, label: string) => void,
  opts: PackageOcrOptions = {},
): Promise<MultiPassOcrResult> {
  const mode: OcrEngineMode = opts.mode ?? 'auto';
  const runFallback = opts.fallbackRunner ?? runTesseractPackageOcr;

  if (mode === 'browser') {
    return runFallback(bundle, lang, onProgress);
  }

  const supa = opts.supabaseEnv ?? resolveSupabaseEnv();
  if (!supa.configured) {
    if (mode === 'cloud') {
      throw new EdgeOcrError('OCR_NOT_CONFIGURED', 'Supabase Cloud OCR endpoint is not configured.');
    }
    const localRes = await runFallback(bundle, lang, onProgress);
    return {
      ...localRes,
      engineUsed: 'tesseract-browser',
      fallbackUsed: true,
      fallbackReason: 'Supabase is not configured — running offline browser Tesseract.js OCR.',
      failureCode: 'OCR_NOT_CONFIGURED',
    };
  }

  onProgress?.(20, 'Reading label via Cloud OCR (Supabase Edge)');
  const uploadBlob = bundle.cloudBlob ?? bundle.colorBlob;

  try {
    const cloud = await invokeEdgeOcr(uploadBlob, lang, { ...opts, supabaseEnv: supa });
    const cleanText = cloud.text.trim();
    const confidence = computeCloudOcrConfidence(cleanText, bundle.isBlurry, cloud.exitCode);
    const charCount = (cleanText.match(/[A-Za-z0-9\u0980-\u09FF]/g) ?? []).length;
    onProgress?.(100, 'Complete');

    return {
      text: cleanText,
      confidence,
      selectedPass: `${cloud.engine} (${cloud.ocrLanguageParam})`,
      passesRun: [{ label: `${cloud.engine} (${cloud.ocrLanguageParam})`, confidence, charCount }],
      engineUsed: 'ocrspace-edge',
      fallbackUsed: false,
    };
  } catch (err) {
    if (mode === 'cloud') throw err;
    const edgeErr =
      err instanceof EdgeOcrError
        ? err
        : new EdgeOcrError('UNKNOWN', err instanceof Error ? err.message : 'Cloud OCR failed.');
    const fallbackReason = formatFallbackNotice(edgeErr);
    onProgress?.(12, 'Switching to browser Tesseract.js fallback');
    const localRes = await runFallback(bundle, lang, onProgress);
    return {
      ...localRes,
      engineUsed: 'tesseract-browser',
      fallbackUsed: true,
      fallbackReason,
      failureCode: edgeErr.code,
    };
  }
}
