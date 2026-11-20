import { hasValidSession, send } from './_auth.js';

export default function handler(req, res) {
  return hasValidSession(req) ? send(res, 200, { ok: true }) : send(res, 401, { ok: false });
}
