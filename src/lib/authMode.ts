// legacy = the shared owner password. supabase = a real account with a role.
// The live deployment stays on legacy until the account list exists.
export const AUTH_MODE = (import.meta.env.VITE_AUTH_MODE ?? 'legacy') as 'legacy' | 'supabase';
export const SUPABASE_AUTH = AUTH_MODE === 'supabase';
