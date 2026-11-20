import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://myuvhvmdftaxvdhrwwmu.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';

export function isAdminConfigured() {
  return SERVICE_KEY.length > 0;
}

let client = null;

// Server-only. Never import this from browser code.
export function adminClient() {
  if (!isAdminConfigured()) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured on the server.');
  if (!client) {
    client = createClient(URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
