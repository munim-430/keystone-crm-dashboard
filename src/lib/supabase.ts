import { createClient } from '@supabase/supabase-js';
import { normalizeCenter } from './data';
import { SUPABASE_AUTH } from './authMode';
import type { Snapshot } from './types';

// Deployment config, not a default project. Both values are required: a build
// that omits them fails in scripts/build-pages.mjs, and this guard keeps a
// misconfigured runtime from silently reading another tenant's rows.
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

if (!SUPABASE_URL || !SUPABASE_KEY) {
  throw new Error(
    'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for this deployment.',
  );
}

// Exported so the account layer signs in on the same client the queries use;
// once a session exists every request carries the user's JWT.
export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: SUPABASE_AUTH,
    autoRefreshToken: SUPABASE_AUTH,
    detectSessionInUrl: true,
  },
});

const PAGE = 1000;

async function fetchCenterRows(): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('b2b_partners')
      .select('*')
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

async function countRows(table: string): Promise<number | null> {
  const { count, error } = await supabase.from(table).select('*', { count: 'exact', head: true });
  return error ? null : count;
}

// Read-only: this module only ever issues SELECTs.
export async function fetchSnapshot(): Promise<Snapshot> {
  const [rows, callLogs, reviewQueue, students] = await Promise.all([
    fetchCenterRows(),
    countRows('b2b_call_logs'),
    countRows('proposal_review_queue'),
    countRows('students'),
  ]);
  return {
    centers: rows.map(normalizeCenter),
    counts: { callLogs, reviewQueue, students },
    fetchedAt: new Date(),
  };
}
