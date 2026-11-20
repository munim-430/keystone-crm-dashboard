import { clearedCookie, send } from './_auth.js';
import { clearedPageCookie } from '../shared/page-session.js';

// Both sign-out paths (legacy password and Supabase account) end here, so the
// page cookie is cleared alongside the shared-password session.
export default function handler(req, res) {
  res.setHeader('Set-Cookie', [clearedCookie(req), clearedPageCookie()]);
  return send(res, 200, { ok: true });
}
