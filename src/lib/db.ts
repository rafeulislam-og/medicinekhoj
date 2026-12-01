/** Live Supabase PostgREST data-access layer (no mock/localStorage fallback). */
import { supabase, hasSupabase } from './supabase';

export type Row = Record<string, any>;
export interface Query {
  eq?: Row;
  in?: Record<string, any[]>;
  search?: { cols: string[]; q: string };
  order?: [string, boolean?];
  limit?: number;
  from?: number;
}

const USER_TABLES = new Set([
  'prescriptions',
  'user_medicines',
  'medicine_schedules',
  'reminder_logs',
  'medicine_inventory',
  'medicine_translations',
  'safety_checks',
  'medicine_comparisons',
]);

let uid: string | null = null;
export const setDbUser = (id: string | null) => {
  uid = id;
};

const clean = (q: string) => q.replace(/[,()%*\\]/g, ' ').trim();

function client() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.');
  }
  return supabase;
}

export const db = {
  async list<T = Row>(table: string, q: Query = {}): Promise<T[]> {
    const sb = client();
    let b = sb.from(table).select('*');
    if (q.eq) for (const [k, v] of Object.entries(q.eq)) b = b.eq(k, v);
    if (q.in) {
      for (const [k, v] of Object.entries(q.in)) {
        if (!v.length) return [];
        b = b.in(k, v);
      }
    }
    if (q.search?.q.trim()) {
      const s = clean(q.search.q);
      b = b.or(q.search.cols.map((c) => `${c}.ilike.%${s}%`).join(','));
    }
    if (q.order) b = b.order(q.order[0], { ascending: q.order[1] ?? true });
    const from = q.from ?? 0;
    const lim = q.limit ?? 1000;
    const { data, error } = await b.range(from, from + lim - 1);
    if (error) throw new Error(error.message);
    return (data ?? []) as T[];
  },

  /** Fetches every row (paginated). */
  async all<T = Row>(table: string, q: Query = {}): Promise<T[]> {
    const out: T[] = [];
    const size = 1000;
    for (let from = 0; ; from += size) {
      const page = await db.list<T>(table, { ...q, from, limit: size });
      out.push(...page);
      if (page.length < size) return out;
    }
  },

  async get<T = Row>(table: string, id: string): Promise<T | null> {
    return (await db.list<T>(table, { eq: { id }, limit: 1 }))[0] ?? null;
  },

  async insert<T = Row>(
    table: string,
    rows: Row | Row[],
    opts: { onConflict?: string; ignoreDuplicates?: boolean } = {},
  ): Promise<T[]> {
    const sb = client();
    const arr = (Array.isArray(rows) ? rows : [rows]).map((r) => ({
      ...(USER_TABLES.has(table) && uid ? { user_id: uid } : {}),
      ...r,
    }));
    if (!arr.length) return [];
    const res = opts.onConflict
      ? await sb.from(table).upsert(arr, { onConflict: opts.onConflict, ignoreDuplicates: opts.ignoreDuplicates }).select()
      : await sb.from(table).insert(arr).select();
    if (res.error) throw new Error(res.error.message);
    return (res.data ?? []) as T[];
  },

  async update(table: string, id: string, patch: Row): Promise<void> {
    const { error } = await client().from(table).update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  },

  async remove(table: string, id: string): Promise<void> {
    const { error } = await client().from(table).delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};

export { hasSupabase };
