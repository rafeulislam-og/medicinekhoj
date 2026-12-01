import { createClient } from '@supabase/supabase-js';

/**
 * Guard against accidentally placing a Supabase secret / service_role key in a browser-exposed VITE_ variable.
 * Safe client keys are either modern publishable keys (`sb_publishable_...`) or legacy `anon` JWTs.
 */
export function isForbiddenSecretKey(key: string): boolean {
  const k = key.trim();
  if (!k) return false;
  if (/^sb_secret_/i.test(k) || /service_role/i.test(k)) return true;
  const parts = k.split('.');
  if (parts.length === 3) {
    try {
      const json = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (json?.role && json.role !== 'anon') return true;
    } catch {
      // Non-JWT or malformed token; handled by Supabase client
    }
  }
  return false;
}

export function resolveSupabaseEnv(
  env: Record<string, string | undefined> = ((import.meta as { env?: Record<string, string | undefined> }).env ?? {}) as Record<string, string | undefined>,
) {
  const url = env.VITE_SUPABASE_URL?.trim();
  const publishableKey = (
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    env.VITE_SUPABASE_ANON_KEY
  )?.trim();

  for (const [name, val] of Object.entries(env)) {
    if (name.startsWith('VITE_') && typeof val === 'string' && isForbiddenSecretKey(val)) {
      throw new Error(`Security error: ${name} contains a secret/service_role key. Only use a Publishable (or anon) key in VITE_ variables.`);
    }
  }

  const configured = Boolean(
    url &&
      publishableKey &&
      /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) &&
      !url.includes('YOUR-') &&
      !publishableKey.includes('YOUR-'),
  );

  return { url: url?.replace(/\/$/, ''), publishableKey, configured };
}

const resolved = resolveSupabaseEnv();

/** True only when real (non-placeholder) Project URL + Publishable/Anon key are configured. */
export const hasSupabase = resolved.configured;

export const supabase = hasSupabase
  ? createClient(resolved.url!, resolved.publishableKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;
