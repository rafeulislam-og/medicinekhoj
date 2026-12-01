/**
 * External API & Deployment Credential Verifier for MedicineKhoj.
 * Usage: npm run verify:apis
 * Tests real connectivity and configuration state without printing secret credentials.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { resolveSupabaseEnv } from '../src/lib/supabase';
import { resolveTranslationProvider, translateWithProvider } from '../src/lib/translate';

for (const envFile of ['.env.local', '.env']) {
  const p = resolve(process.cwd(), envFile);
  if (existsSync(p) && typeof process.loadEnvFile === 'function') process.loadEnvFile(p);
}

const envMap = process.env as Record<string, string | undefined>;
const supa = resolveSupabaseEnv(envMap);

async function probe(name: string, fn: () => Promise<string>) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    console.log(`PASS  ${name} — ${detail} (${Date.now() - t0}ms)`);
  } catch (e) {
    console.log(`WARN  ${name} — ${(e as Error).message} (${Date.now() - t0}ms)`);
  }
}

async function main() {
  console.log('MedicineKhoj External Services & Credential Audit');
  console.log('=================================================');

  await probe('Supabase REST & Auth', async () => {
    if (!supa.configured || !supa.url || !supa.publishableKey) {
      throw new Error('VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY missing');
    }
    const sb = createClient(supa.url, supa.publishableKey, { auth: { persistSession: false } });
    const [{ count, error }, authRes] = await Promise.all([
      sb.from('medicines').select('*', { count: 'exact', head: true }),
      fetch(`${supa.url}/auth/v1/settings`, {
        headers: { apikey: supa.publishableKey },
        signal: AbortSignal.timeout(10000),
      }),
    ]);
    if (error) throw new Error(error.message);
    if (!authRes.ok) throw new Error(`Auth settings HTTP ${authRes.status}`);
    return `Host=${new URL(supa.url).host}; medicines=${count ?? 0}; Auth HTTP ${authRes.status}`;
  });

  await probe('OpenStreetMap Overpass API (MediFind community discovery)', async () => {
    const query = '[out:json][timeout:10];node[amenity=pharmacy](23.745,90.375,23.748,90.378);out count;';
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': 'MedicineKhoj/1.0 (https://github.com)',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { elements?: { tags?: { total?: string } }[] };
    const total = j.elements?.[0]?.tags?.total ?? '0';
    return `HTTP ${res.status} (Dhaka Dhanmondi probe returned count=${total})`;
  });

  await probe('Configured Translation Provider (MediTranslate)', async () => {
    const cfg = resolveTranslationProvider(envMap);
    if (!cfg.configured) {
      return `Provider=${cfg.id} (unconfigured — MediTranslate shows explicit unavailable state)`;
    }
    const res = await translateWithProvider('Paracetamol tablet', 'en', 'bn', { providerOverride: cfg });
    return `Provider=${res.engine} (${res.engineVersion}) -> "${res.translatedText.slice(0, 32)}"`;
  });

  await probe('Official DGHS FHIR Server (reference data check)', async () => {
    const res = await fetch('https://fhir.dghs.gov.bd/', { redirect: 'follow', signal: AbortSignal.timeout(10000) });
    return `HTTP ${res.status} (${res.headers.get('content-type') ?? 'unknown'})`;
  });

  await probe('Official DGHS Open Concept Lab (terminology check)', async () => {
    const res = await fetch('https://tr.ocl.dghs.gov.bd/', { redirect: 'follow', signal: AbortSignal.timeout(10000) });
    return `HTTP ${res.status} (${res.headers.get('content-type') ?? 'unknown'})`;
  });

  console.log('\nEnvironment Variable Presence Check (values redacted):');
  for (const key of [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    'VITE_CONTACT_EMAIL',
    'VITE_TRANSLATE_PROVIDER',
    'VITE_LIBRETRANSLATE_URL',
    'VITE_SELF_HOSTED_TRANSLATE_URL',
    'VITE_MYMEMORY_EMAIL',
    'DATABASE_URL',
    'SUPABASE_SECRET_KEY',
  ]) {
    console.log(`  - ${key}: ${envMap[key]?.trim() ? 'CONFIGURED' : 'NOT SET'}`);
  }

  console.log('\nStatic PWA & SEO Assets:');
  for (const rel of ['public/favicon.svg', 'public/manifest.webmanifest', 'public/sw.js', 'public/robots.txt', 'public/sitemap.xml', 'public/og-preview.svg']) {
    console.log(`  - ${rel}: ${existsSync(resolve(process.cwd(), rel)) ? 'PRESENT' : 'MISSING'}`);
  }
}

void main();
