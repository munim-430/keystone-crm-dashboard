import { checkPassword, isConfigured, readJson, send, sessionCookie } from './_auth.js';
import { LOGIN_RATE_LIMIT, enforceRateLimit } from './_rateLimit.js';

const FAIL_DELAY_MS = 700;

// The handler is created with an injectable delay and gate so tests can prove
// the 429 path without waiting for the real fail delay. Production takes the
// defaults: a 700 ms delay on a wrong password and the shared login window.
export function createLoginHandler({
  delayMs = FAIL_DELAY_MS,
  limit = (req, res) => enforceRateLimit(req, res, LOGIN_RATE_LIMIT),
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });

    // Before the password comparison: a wrong-password loop must not be able to
    // spend CPU and a 700 ms delay per guess for free.
    if (!limit(req, res)) return undefined;

    if (!isConfigured()) {
      return send(res, 500, { ok: false, error: 'DASHBOARD_PASSWORD is not set on the server.' });
    }
    const body = await readJson(req);
    if (!checkPassword(typeof body.password === 'string' ? body.password : '')) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return send(res, 401, { ok: false, error: 'Wrong password.' });
    }
    res.setHeader('Set-Cookie', sessionCookie(req));
    return send(res, 200, { ok: true });
  };
}

export default createLoginHandler();
