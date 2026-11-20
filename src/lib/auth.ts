import { clearPageSession } from './pageSession';

export async function checkSession(): Promise<boolean> {
  try {
    const res = await fetch('/api/session', { credentials: 'same-origin' });
    await res.text();
    return res.ok;
  } catch {
    return false;
  }
}

export async function login(password: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ password }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return res.ok ? { ok: true } : { ok: false, error: body.error || 'Sign-in failed.' };
  } catch {
    return { ok: false, error: 'Could not reach the server.' };
  }
}

export async function logout(): Promise<void> {
  // Both modes end here: clear the page cookie the 58 pages are guarded by,
  // then the shared-password session. /api/logout also clears both server-side.
  await clearPageSession();
  await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
    .then((res) => res.text())
    .catch(() => undefined);
}

import { supabase } from './supabase';

export type AccountRole = 'owner' | 'admin' | 'caller' | 'viewer';

export interface SessionContext {
  userId: string;
  email: string;
  profileId: string;
  name: string;
  tenantId: string;
  role: AccountRole;
}

// One place resolves the account, its profile and its membership role.
export async function loadSessionContext(): Promise<SessionContext | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const authUser = sessionData.session?.user;
  if (!authUser) return null;

  const { data: profile, error } = await supabase
    .from('users')
    .select('id,name,auth_user_id,tenant_id')
    .eq('auth_user_id', authUser.id)
    .maybeSingle();
  if (error || !profile) return null;

  const { data: membership } = await supabase
    .from('memberships')
    .select('role,status')
    .eq('user_id', profile.id)
    .eq('tenant_id', profile.tenant_id)
    .maybeSingle();
  if (!membership || membership.status === 'disabled') return null;

  return {
    userId: authUser.id,
    email: authUser.email ?? '',
    profileId: profile.id,
    name: profile.name,
    tenantId: profile.tenant_id,
    role: membership.role as AccountRole,
  };
}

export async function signInWithAccount(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    return {
      ok: false,
      error: /invalid/i.test(error.message) ? 'Wrong email or password.' : error.message,
    };
  }
  return { ok: true };
}

export async function signOutAccount(): Promise<void> {
  // A failed Auth call must not leave the page cookie behind.
  await supabase.auth.signOut().catch(() => undefined);
  await logout();
}
