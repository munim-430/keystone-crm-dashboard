import { createClient } from '@supabase/supabase-js';

// Deployment config, not a default project. A server without SUPABASE_URL must
// fail loudly rather than reading another tenant's rows.
const URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();

export function isAdminConfigured() {
  return URL.length > 0 && SERVICE_KEY.length > 0;
}

let client = null;

// Server-only. Never import this from browser code.
export function adminClient() {
  if (!URL) throw new Error('SUPABASE_URL is not configured on the server.');
  if (!SERVICE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured on the server.');
  if (!client) {
    client = createClient(URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
