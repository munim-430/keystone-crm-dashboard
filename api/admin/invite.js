import { hasValidSession, readJson, send } from '../_auth.js';
import { legacyProfileRole, validateInvite } from '../_invite.js';
import { adminClient, isAdminConfigured } from '../_supabaseAdmin.js';

const TENANT_ID = '00000000-0000-0000-0000-000000000001';

function originOf(req) {
  const candidate = req.headers.origin || `https://${req.headers.host || 'keystone-crm-dashboard.vercel.app'}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('bad protocol');
    return url.origin;
  } catch {
    return 'https://keystone-crm-dashboard.vercel.app';
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });

  // Transitional gate: the shared owner session. Ticket 04 replaces this with a
  // Supabase JWT and an owner/admin role check.
  if (!hasValidSession(req)) return send(res, 401, { ok: false, error: 'Sign in first.' });

  const body = await readJson(req);
  const check = validateInvite(body);
  if (!check.ok) return send(res, 400, { ok: false, errors: check.errors });
  const { email, role, hub, phone, profileId, pin } = check.value;

  if (body.dryRun === true) {
    return send(res, 200, { ok: true, dryRun: true, value: check.value });
  }
  if (!isAdminConfigured()) {
    return send(res, 500, { ok: false, error: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured on the server.' });
  }

  const admin = adminClient();
  let authUser = null;
  let existingProfile = null;
  try {
    if (profileId || pin) {
      let query = admin.from('users').select('id,name,role,hub,tenant_id,auth_user_id,email').limit(1);
      query = profileId ? query.eq('id', profileId) : query.eq('pin', pin);
      const { data: profile, error: profileLookupError } = await query.maybeSingle();
      if (profileLookupError) throw new Error(profileLookupError.message);
      if (!profile) return send(res, 404, { ok: false, error: 'No profile matches that id or PIN.' });
      if (profile.tenant_id !== TENANT_ID) return send(res, 403, { ok: false, error: 'Profile belongs to another tenant.' });
      if (profile.auth_user_id) return send(res, 409, { ok: false, error: 'That profile already has an account.' });
      if (profile.email && profile.email.toLowerCase() !== email) {
        return send(res, 409, { ok: false, error: 'That profile already has a different email.' });
      }
      existingProfile = profile;
    }
    const name = check.value.name || existingProfile?.name;
    if (!name) return send(res, 400, { ok: false, error: 'A name is required.' });

    const { data, error } = await admin.auth.admin.generateLink({
      type: 'invite',
      email,
      options: { redirectTo: `${originOf(req)}/accept-invite` },
    });
    if (error) {
      const exists = /already/i.test(error.message);
      return send(res, exists ? 409 : 502, { ok: false, error: exists ? 'An account with that email already exists.' : error.message });
    }
    authUser = data.user;

    const invitedAt = new Date().toISOString();
    let profileUserId = authUser.id;
    if (existingProfile) {
      profileUserId = existingProfile.id;
      const { error: profileError } = await admin.from('users').update({
        auth_user_id: authUser.id,
        email,
        name,
        role: legacyProfileRole(role),
        hub,
        phone,
        is_active: true,
        invited_at: invitedAt,
      }).eq('id', existingProfile.id);
      if (profileError) throw new Error(profileError.message);
    } else {
      const { error: profileError } = await admin.from('users').insert({
        id: authUser.id,
        auth_user_id: authUser.id,
        email,
        pin: null,
        name,
        role: legacyProfileRole(role),
        hub,
        phone,
        is_active: true,
        invited_at: invitedAt,
        tenant_id: TENANT_ID,
      });
      if (profileError) throw new Error(profileError.message);
    }

    const { error: membershipError } = await admin.from('memberships').upsert(
      { tenant_id: TENANT_ID, user_id: profileUserId, role, status: 'invited' },
      { onConflict: 'tenant_id,user_id' },
    );
    if (membershipError) throw new Error(membershipError.message);

    return send(res, 200, {
      ok: true,
      dryRun: false,
      userId: authUser.id,
      profileId: profileUserId,
      email,
      // The owner forwards this one-time link. No email is sent, so the route
      // works before SMTP is configured.
      actionLink: data.properties?.action_link ?? null,
      emailSent: false,
    });
  } catch (error) {
    if (authUser?.id) {
      await admin.auth.admin.deleteUser(authUser.id).catch(() => undefined);
    }
    return send(res, 500, { ok: false, error: error instanceof Error ? error.message : 'Invite failed.' });
  }
}
