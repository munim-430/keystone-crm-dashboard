import { supabaseTenantStore } from '../tenant/_store.js';
import { PAGE_SESSION_RATE_LIMIT, enforceRateLimit } from '../_rateLimit.js';
import { createPageSessionHandler } from './_page.js';

// POST /api/session/page — mint the signed page cookie from a verified account.
// DELETE /api/session/page — clear it (the sign-out paths call this).
//
// The mint is rate limited because it verifies a bearer token and reads two
// tables; the DELETE is not, so a rate-limited sign-in can still sign out.
export function createPageSessionRoute({
  store = supabaseTenantStore,
  limit = (req, res) => enforceRateLimit(req, res, PAGE_SESSION_RATE_LIMIT),
} = {}) {
  const handler = createPageSessionHandler({ store });

  return async function pageSessionRoute(req, res) {
    if (req.method === 'POST' && !limit(req, res)) return undefined;
    return handler(req, res);
  };
}

export default createPageSessionRoute();
