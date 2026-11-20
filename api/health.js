import { send } from './_auth.js';

// Version is the deployed commit, never a tenant, a person or a key. It is read
// per request so a test and a redeploy do not depend on module-load order.
export function healthVersion(env = process.env) {
  const sha = String(env.VERCEL_GIT_COMMIT_SHA || '').trim();
  if (sha) return sha.slice(0, 12);
  const app = String(env.APP_VERSION || '').trim();
  return app || 'dev';
}

// GET /api/health — the uptime-check contract. It is deliberately tiny: no
// tenant data, no database read, no session. The body is exactly { ok, version }.
export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, { ok: false, error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = 200;

  if (req.method === 'HEAD') {
    res.end();
    return undefined;
  }
  return res.end(JSON.stringify({ ok: true, version: healthVersion() }));
}
