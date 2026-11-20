import { checkPassword, isConfigured, readJson, send, sessionCookie } from './_auth.js';

const FAIL_DELAY_MS = 700;

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
  if (!isConfigured()) {
    return send(res, 500, { ok: false, error: 'DASHBOARD_PASSWORD is not set on the server.' });
  }
  const body = await readJson(req);
  if (!checkPassword(typeof body.password === 'string' ? body.password : '')) {
    await new Promise((resolve) => setTimeout(resolve, FAIL_DELAY_MS));
    return send(res, 401, { ok: false, error: 'Wrong password.' });
  }
  res.setHeader('Set-Cookie', sessionCookie(req));
  return send(res, 200, { ok: true });
}
