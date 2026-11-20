import { clearedCookie, send } from './_auth.js';

export default function handler(req, res) {
  res.setHeader('Set-Cookie', clearedCookie(req));
  return send(res, 200, { ok: true });
}
