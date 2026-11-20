import { createClient } from '@supabase/supabase-js';
import { normalizeCenter } from './data';
import type { Snapshot } from './types';

// Publishable (browser-safe) key: Supabase issues it to be shipped in client code.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://myuvhvmdftaxvdhrwwmu.supabase.co';
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_JxGaanhRLZCmGhUskHs4LQ_SI1y7aNy';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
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
