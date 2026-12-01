/**
 * Translation provider abstraction + clinical integrity verifier for MediTranslate.
 * Supports configurable local/self-hosted engines (LibreTranslate, BUET BanglaT5/NLLB FastAPI endpoint),
 * optional MyMemory fallback, or explicit 'none' unavailable state (never fabricates translations).
 */

const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';

export type TranslationProviderId = 'libretranslate' | 'self_hosted' | 'mymemory' | 'none';

export interface TranslationProviderInfo {
  id: TranslationProviderId;
  label: string;
  version: string;
  endpoint?: string;
  configured: boolean;
  reason?: string;
}

export class TranslationUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TranslationUnavailableError';
  }
}

export function chunkText(text: string, max = 450): string[] {
  const sentences = text
    .replace(/\r/g, '')
    .split(/(?<=[.!?।\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  const push = () => {
    if (cur) {
      chunks.push(cur);
      cur = '';
    }
  };
  for (const s of sentences) {
    if (s.length > max) {
      push();
      for (let i = 0; i < s.length; i += max) chunks.push(s.slice(i, i + max));
      continue;
    }
    if ((cur + ' ' + s).trim().length > max) push();
    cur = (cur + ' ' + s).trim();
  }
  push();
  return chunks;
}

export async function translate(
  text: string,
  from = 'en',
  to = 'bn',
  fetchImpl: typeof fetch = fetch,
  email = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MYMEMORY_EMAIL,
) {
  const out: string[] = [];
  for (const c of chunkText(text)) {
    const url = `${MYMEMORY_ENDPOINT}?q=${encodeURIComponent(c)}&langpair=${from}|${to}${email ? `&de=${encodeURIComponent(email)}` : ''}`;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Translation service error (${res.status})`);
    const j = await res.json();
    if (j.responseStatus !== 200 && j.responseStatus !== '200') {
      throw new Error(j.responseDetails || 'Translation failed (daily free limit may be reached)');
    }
    out.push(j.responseData.translatedText as string);
  }
  return out.join('\n');
}

export function resolveTranslationProvider(
  env: Record<string, string | undefined> = (import.meta as { env?: Record<string, string | undefined> }).env ?? {},
): TranslationProviderInfo {
  const raw = (env.VITE_TRANSLATE_PROVIDER ?? 'mymemory').trim().toLowerCase();

  if (raw === 'none' || raw === 'disabled') {
    return {
      id: 'none',
      label: 'No translation provider configured',
      version: 'none',
      configured: false,
      reason: 'Translation engine is unconfigured (VITE_TRANSLATE_PROVIDER=none).',
    };
  }

  if (raw === 'libretranslate') {
    const url = env.VITE_LIBRETRANSLATE_URL?.trim().replace(/\/+$/, '');
    if (!url) {
      return {
        id: 'none',
        label: 'LibreTranslate (URL missing)',
        version: 'unconfigured',
        configured: false,
        reason: 'LibreTranslate selected but VITE_LIBRETRANSLATE_URL is not configured.',
      };
    }
    return {
      id: 'libretranslate',
      label: 'Self-hosted LibreTranslate (Argos NMT)',
      version: 'libretranslate-v1',
      endpoint: url,
      configured: true,
    };
  }

  if (raw === 'self_hosted' || raw === 'banglat5' || raw === 'nllb') {
    const url = env.VITE_SELF_HOSTED_TRANSLATE_URL?.trim().replace(/\/+$/, '');
    if (!url) {
      return {
        id: 'none',
        label: 'Self-hosted NMT (URL missing)',
        version: 'unconfigured',
        configured: false,
        reason: 'Self-hosted NMT selected but VITE_SELF_HOSTED_TRANSLATE_URL is not configured.',
      };
    }
    return {
      id: 'self_hosted',
      label: 'Self-hosted NMT (BanglaT5 / NLLB-200)',
      version: 'self-hosted-v1',
      endpoint: url,
      configured: true,
    };
  }

  return {
    id: 'mymemory',
    label: 'MyMemory Free Tier (external API)',
    version: 'mymemory-v1',
    endpoint: MYMEMORY_ENDPOINT,
    configured: true,
  };
}

export async function translateWithProvider(
  text: string,
  from: 'en' | 'bn',
  to: 'en' | 'bn',
  opts?: {
    providerOverride?: TranslationProviderInfo;
    fetchImpl?: typeof fetch;
    email?: string;
  },
): Promise<{ translatedText: string; engine: TranslationProviderId; engineVersion: string }> {
  const provider = opts?.providerOverride ?? resolveTranslationProvider();
  const fetchImpl = opts?.fetchImpl ?? fetch;

  if (!provider.configured || provider.id === 'none') {
    throw new TranslationUnavailableError(
      provider.reason || 'No translation provider is currently configured. Review the original leaflet text instead.',
    );
  }

  const trimmed = text.trim();
  if (!trimmed) return { translatedText: '', engine: provider.id, engineVersion: provider.version };
  if (from === to) return { translatedText: trimmed, engine: provider.id, engineVersion: provider.version };

  if (provider.id === 'libretranslate') {
    const chunks = chunkText(trimmed, 900);
    const out: string[] = [];
    for (const c of chunks) {
      const res = await fetchImpl(`${provider.endpoint}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: c, source: from, target: to, format: 'text' }),
      });
      if (!res.ok) throw new TranslationUnavailableError(`LibreTranslate error (HTTP ${res.status})`);
      const data = (await res.json()) as { translatedText?: string };
      if (!data.translatedText) throw new TranslationUnavailableError('LibreTranslate returned an empty payload.');
      out.push(data.translatedText);
    }
    return { translatedText: out.join('\n'), engine: provider.id, engineVersion: provider.version };
  }

  if (provider.id === 'self_hosted') {
    const chunks = chunkText(trimmed, 900);
    const out: string[] = [];
    for (const c of chunks) {
      const res = await fetchImpl(provider.endpoint!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: c, source: from, target: to }),
      });
      if (!res.ok) throw new TranslationUnavailableError(`Self-hosted NMT error (HTTP ${res.status})`);
      const data = (await res.json()) as { translatedText?: string; translation?: string };
      const val = data.translatedText ?? data.translation;
      if (!val) throw new TranslationUnavailableError('Self-hosted NMT endpoint returned an empty response.');
      out.push(val);
    }
    return { translatedText: out.join('\n'), engine: provider.id, engineVersion: provider.version };
  }

  try {
    const translatedText = await translate(trimmed, from, to, fetchImpl, opts?.email);
    return { translatedText, engine: provider.id, engineVersion: provider.version };
  } catch (e) {
    throw new TranslationUnavailableError((e as Error).message || 'Translation service unavailable.');
  }
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toEnDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

function extractNumericTokens(s: string): string[] {
  return [...new Set((toEnDigits(s).match(/\d+(?:\.\d+)?/g) ?? []))].sort();
}

const EN_NEGATION_RE = /\b(do not|don't|never|avoid|contraindicated|must not|stop taking)\b/i;
const BN_NEGATION_RE = /(করবেন না|খাবেন না|নেবেন না|নিষেধ|এড়িয়ে চলুন|বন্ধ করুন|কখনই|সতর্ক)/;

/**
 * Compares original vs machine-translated clinical text for dropped numbers/strengths or
 * dropped warning negations so potentially altered clinical instructions are flagged for manual review.
 */
export function auditTranslationIntegrity(
  original: string,
  translated: string,
): { flagged: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const origNums = extractNumericTokens(original);
  const transNums = new Set(extractNumericTokens(translated));

  const missingNums = origNums.filter((n) => !transNums.has(n));
  if (missingNums.length > 0) {
    reasons.push(`Numbers/strengths (${missingNums.join(', ')}) differ or were dropped in translation`);
  }

  if (EN_NEGATION_RE.test(original) && !BN_NEGATION_RE.test(translated) && !EN_NEGATION_RE.test(translated)) {
    reasons.push('Safety prohibition/negation wording should be verified against original English warning');
  }

  return { flagged: reasons.length > 0, reasons };
}
