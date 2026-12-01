// MedicineKhoj MediLens Edge Function — Server-side proxy for OCR.space API.
// Reads OCR_SPACE_API_KEY exclusively from Deno.env (never exposed to clients or responses).
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

const OCRSPACE_ENDPOINT = 'https://api.ocr.space/parse/image';
const MAX_OCR_BYTES = 1024 * 1024; // 1 MB free-tier limit enforced by OCR.space
const UPSTREAM_TIMEOUT_MS = 15_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 25;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

type RequestedLang = 'eng' | 'ben' | 'eng+ben';

interface OcrSpaceParsedResult {
  ParsedText?: string;
  ErrorMessage?: string;
  ErrorDetails?: string;
  FileParseExitCode?: number;
}

interface OcrSpaceApiResponse {
  ParsedResults?: OcrSpaceParsedResult[];
  OCRExitCode?: number;
  IsErroredOnProcessing?: boolean;
  ErrorMessage?: string | string[];
  ErrorDetails?: string;
  ProcessingTimeInMilliseconds?: string;
}

interface OcrSpaceCallResult {
  ok: boolean;
  text: string;
  exitCode: number;
  processingMs: number | null;
  engine: '2' | '3';
  ocrLang: string;
  httpStatus: number;
  code: string;
  error: string;
}

const rateBuckets = new Map<string, number[]>();

function getClientKey(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const realIp = req.headers.get('x-real-ip')?.trim();
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  return cfIp || fwd || realIp || 'anonymous';
}

function checkRateLimit(clientKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const existing = (rateBuckets.get(clientKey) ?? []).filter((ts) => ts > cutoff);

  if (rateBuckets.size > 500) {
    for (const [k, list] of rateBuckets.entries()) {
      if (!list.some((ts) => ts > cutoff)) rateBuckets.delete(k);
    }
  }

  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateBuckets.set(clientKey, existing);
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  rateBuckets.set(clientKey, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function sniffImageMime(bytes: Uint8Array): { mime: string; ext: string; filetype: string } | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg', filetype: 'JPG' };
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mime: 'image/png', ext: 'png', filetype: 'PNG' };
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45
  ) {
    return { mime: 'image/webp', ext: 'webp', filetype: 'WEBP' };
  }
  return null;
}

function decodeBase64Image(input: string): Uint8Array {
  const cleaned = input.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sanitizeErrorText(raw: string, apiKey: string): string {
  const safe = apiKey ? raw.split(apiKey).join('[redacted]') : raw;
  return safe.trim().slice(0, 260) || 'Upstream OCR request failed.';
}

function normalizeLang(raw: unknown): RequestedLang {
  if (raw === 'eng' || raw === 'ben' || raw === 'eng+ben') return raw;
  return 'eng+ben';
}

function formatErrorMessage(err: string | string[] | undefined): string {
  if (!err) return '';
  return Array.isArray(err) ? err.filter(Boolean).join('; ') : err;
}

function classifyUpstreamFailure(status: number, message: string, exitCode?: number): {
  httpStatus: number;
  code: string;
} {
  const lower = message.toLowerCase();
  if (status === 429 || /limit|quota|maximum|too many requests|500 times/i.test(lower)) {
    return { httpStatus: 429, code: 'OCR_QUOTA_EXCEEDED' };
  }
  if (exitCode === 6 || /timed out|timeout|e101/i.test(lower)) {
    return { httpStatus: 504, code: 'OCR_TIMEOUT' };
  }
  if (status === 401 || status === 403 || /invalid api key|apikey|unauthorized/i.test(lower)) {
    return { httpStatus: 502, code: 'OCR_AUTH_ERROR' };
  }
  return { httpStatus: 502, code: 'OCR_UPSTREAM_ERROR' };
}

async function callOcrSpace(opts: {
  apiKey: string;
  imageBytes: Uint8Array;
  mime: string;
  ext: string;
  filetype: string;
  ocrLang: 'eng' | 'ben' | 'auto';
  engine: '2' | '3';
}): Promise<OcrSpaceCallResult> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(opts.imageBytes)], { type: opts.mime });
  form.append('file', blob, `medilens-label.${opts.ext}`);
  form.append('filetype', opts.filetype);
  form.append('language', opts.ocrLang);
  form.append('OCREngine', opts.engine);
  form.append('scale', 'true');
  form.append('isOverlayRequired', 'false');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(OCRSPACE_ENDPOINT, {
      method: 'POST',
      headers: { apikey: opts.apiKey },
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    const isTimeout = err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (isTimeout || (err instanceof Error && /timeout|abort/i.test(err.name + err.message))) {
      return {
        ok: false,
        text: '',
        exitCode: 6,
        processingMs: null,
        engine: opts.engine,
        ocrLang: opts.ocrLang,
        httpStatus: 504,
        code: 'OCR_TIMEOUT',
        error: 'Cloud OCR timed out while processing the package image.',
      };
    }
    return {
      ok: false,
      text: '',
      exitCode: 0,
      processingMs: null,
      engine: opts.engine,
      ocrLang: opts.ocrLang,
      httpStatus: 502,
      code: 'OCR_NETWORK_ERROR',
      error: 'Could not reach Cloud OCR service.',
    };
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    const rawBody = await res.text().catch(() => '');
    const classified = classifyUpstreamFailure(res.status, rawBody || `HTTP ${res.status}`);
    return {
      ok: false,
      text: '',
      exitCode: 0,
      processingMs: null,
      engine: opts.engine,
      ocrLang: opts.ocrLang,
      httpStatus: classified.httpStatus,
      code: classified.code,
      error:
        classified.code === 'OCR_QUOTA_EXCEEDED'
          ? 'Cloud OCR rate or daily quota limit reached.'
          : classified.code === 'OCR_AUTH_ERROR'
            ? 'Cloud OCR service authentication failed.'
            : `Cloud OCR returned HTTP ${res.status}.`,
    };
  }

  let data: OcrSpaceApiResponse;
  try {
    data = (await res.json()) as OcrSpaceApiResponse;
  } catch {
    return {
      ok: false,
      text: '',
      exitCode: 0,
      processingMs: null,
      engine: opts.engine,
      ocrLang: opts.ocrLang,
      httpStatus: 502,
      code: 'OCR_INVALID_RESPONSE',
      error: 'Cloud OCR returned an invalid response payload.',
    };
  }

  const exitCode = Number(data.OCRExitCode ?? 0);
  const topErr = formatErrorMessage(data.ErrorMessage) || data.ErrorDetails || '';
  const parsed = Array.isArray(data.ParsedResults) ? data.ParsedResults : [];
  const text = parsed
    .map((p) => (typeof p.ParsedText === 'string' ? p.ParsedText : ''))
    .join('\n')
    .trim();

  if (data.IsErroredOnProcessing || (exitCode !== 1 && exitCode !== 2 && !text)) {
    const partErr = parsed.map((p) => p.ErrorMessage || p.ErrorDetails || '').filter(Boolean).join('; ');
    const msg = sanitizeErrorText(topErr || partErr || `OCR exit code ${exitCode}`, opts.apiKey);
    const classified = classifyUpstreamFailure(res.status, msg, exitCode);
    return {
      ok: false,
      text: '',
      exitCode: Number.isFinite(exitCode) ? exitCode : 0,
      processingMs: null,
      engine: opts.engine,
      ocrLang: opts.ocrLang,
      httpStatus: classified.httpStatus,
      code: classified.code,
      error:
        classified.code === 'OCR_QUOTA_EXCEEDED'
          ? 'Cloud OCR rate or daily quota limit reached.'
          : classified.code === 'OCR_TIMEOUT'
            ? 'Cloud OCR timed out waiting for image recognition.'
            : classified.code === 'OCR_AUTH_ERROR'
              ? 'Cloud OCR upstream key rejected.'
              : msg,
    };
  }

  const processingMs = data.ProcessingTimeInMilliseconds ? Number(data.ProcessingTimeInMilliseconds) : null;
  return {
    ok: true,
    text,
    exitCode: Number.isFinite(exitCode) ? exitCode : 1,
    processingMs: processingMs != null && Number.isFinite(processingMs) ? processingMs : null,
    engine: opts.engine,
    ocrLang: opts.ocrLang,
    httpStatus: 200,
    code: 'OK',
    error: '',
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS });
  }

  const apiKey = Deno.env.get('OCR_SPACE_API_KEY')?.trim() ?? '';

  if (req.method === 'GET') {
    return jsonResponse(
      {
        ok: Boolean(apiKey),
        service: 'medilens-ocr',
        configured: Boolean(apiKey),
        maxBytes: MAX_OCR_BYTES,
        supportedLanguages: ['eng', 'ben', 'eng+ben'],
      },
      apiKey ? 200 : 503,
    );
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Use POST with a package image.' }, 405);
  }

  const rate = checkRateLimit(getClientKey(req));
  if (!rate.allowed) {
    return jsonResponse(
      {
        ok: false,
        code: 'OCR_QUOTA_EXCEEDED',
        error: 'Too many OCR requests. Please retry shortly or use browser fallback OCR.',
      },
      429,
      { 'Retry-After': String(rate.retryAfterSec) },
    );
  }

  if (!apiKey) {
    return jsonResponse(
      {
        ok: false,
        code: 'OCR_NOT_CONFIGURED',
        error: 'Cloud OCR API key is not configured on the server.',
      },
      503,
    );
  }

  let imageBytes: Uint8Array | null;
  let language: RequestedLang;
  const contentType = (req.headers.get('content-type') || '').toLowerCase();

  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      language = normalizeLang(form.get('language'));
      if (!(file instanceof Blob)) {
        return jsonResponse({ ok: false, code: 'INVALID_IMAGE', error: 'Missing image file in form payload.' }, 400);
      }
      if (file.size === 0) {
        return jsonResponse({ ok: false, code: 'INVALID_IMAGE', error: 'Uploaded image file is empty.' }, 400);
      }
      if (file.size > MAX_OCR_BYTES) {
        return jsonResponse(
          { ok: false, code: 'IMAGE_TOO_LARGE', error: 'Image exceeds the 1 MB Cloud OCR limit.' },
          413,
        );
      }
      imageBytes = new Uint8Array(await file.arrayBuffer());
    } else {
      const body = (await req.json()) as { base64Image?: string; language?: unknown };
      language = normalizeLang(body?.language);
      if (!body?.base64Image || typeof body.base64Image !== 'string') {
        return jsonResponse(
          { ok: false, code: 'INVALID_IMAGE', error: 'Missing base64Image or multipart image file.' },
          400,
        );
      }
      imageBytes = decodeBase64Image(body.base64Image);
    }
  } catch {
    return jsonResponse({ ok: false, code: 'INVALID_IMAGE', error: 'Could not parse image request payload.' }, 400);
  }

  if (!imageBytes || imageBytes.length === 0) {
    return jsonResponse({ ok: false, code: 'INVALID_IMAGE', error: 'Empty image payload.' }, 400);
  }
  if (imageBytes.length > MAX_OCR_BYTES) {
    return jsonResponse(
      { ok: false, code: 'IMAGE_TOO_LARGE', error: 'Image exceeds the 1 MB Cloud OCR limit.' },
      413,
    );
  }

  const imgInfo = sniffImageMime(imageBytes);
  if (!imgInfo) {
    return jsonResponse(
      { ok: false, code: 'INVALID_IMAGE', error: 'Unsupported image format. Use JPG, PNG, or WebP.' },
      400,
    );
  }

  const primarySpec: { ocrLang: 'eng' | 'ben' | 'auto'; engine: '2' | '3' } =
    language === 'eng'
      ? { ocrLang: 'eng', engine: '2' }
      : language === 'ben'
        ? { ocrLang: 'ben', engine: '3' }
        : { ocrLang: 'auto', engine: '3' };

  const primary = await callOcrSpace({
    apiKey,
    imageBytes,
    ...imgInfo,
    ...primarySpec,
  });

  if (primary.ok && primary.text.trim()) {
    return jsonResponse({
      ok: true,
      provider: 'ocrspace',
      engine: `OCR.space Engine ${primary.engine}`,
      language,
      ocrLanguageParam: primary.ocrLang,
      exitCode: primary.exitCode,
      processingMs: primary.processingMs,
      text: primary.text,
    });
  }

  // If bilingual auto-detect yielded empty text cleanly (or non-quota/non-timeout/non-auth failure), try Engine 2 English fallback once
  if (
    language === 'eng+ben' &&
    (primary.ok || (primary.code !== 'OCR_QUOTA_EXCEEDED' && primary.code !== 'OCR_TIMEOUT' && primary.code !== 'OCR_AUTH_ERROR'))
  ) {
    const engRetry = await callOcrSpace({
      apiKey,
      imageBytes,
      ...imgInfo,
      ocrLang: 'eng',
      engine: '2',
    });
    if (engRetry.ok) {
      return jsonResponse({
        ok: true,
        provider: 'ocrspace',
        engine: `OCR.space Engine ${engRetry.engine}`,
        language,
        ocrLanguageParam: engRetry.ocrLang,
        exitCode: engRetry.exitCode,
        processingMs: engRetry.processingMs,
        text: engRetry.text,
      });
    }
    if (!primary.ok) {
      return jsonResponse(
        { ok: false, code: engRetry.code, error: engRetry.error },
        engRetry.httpStatus,
        engRetry.httpStatus === 429 ? { 'Retry-After': '60' } : {},
      );
    }
  }

  if (!primary.ok) {
    return jsonResponse(
      { ok: false, code: primary.code, error: primary.error },
      primary.httpStatus,
      primary.httpStatus === 429 ? { 'Retry-After': '60' } : {},
    );
  }

  return jsonResponse({
    ok: true,
    provider: 'ocrspace',
    engine: `OCR.space Engine ${primary.engine}`,
    language,
    ocrLanguageParam: primary.ocrLang,
    exitCode: primary.exitCode,
    processingMs: primary.processingMs,
    text: primary.text,
  });
});
