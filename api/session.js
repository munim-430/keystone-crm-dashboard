import { hasValidSession, send } from './_auth.js';
import { pageSessionFromRequest } from '../shared/page-session.js';

// The client guard on the 58 static pages asks this route whether the visitor
// holds any session. It answers for both modes: the legacy shared password and
// the short-lived page cookie minted from a Supabase account.
export default async function handler(req, res) {
  if (hasValidSession(req)) return send(res, 200, { ok: true, mode: 'legacy' });

  const page = await pageSessionFromRequest(req);
  if (page) return send(res, 200, { ok: true, mode: 'member', role: page.role });

  return send(res, 401, { ok: false });
}
