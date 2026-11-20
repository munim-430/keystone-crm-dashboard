import { supabaseTenantStore } from '../tenant/_store.js';
import { createPageSessionHandler } from './_page.js';

// POST /api/session/page — mint the signed page cookie from a verified account.
// DELETE /api/session/page — clear it (the sign-out paths call this).
export default createPageSessionHandler({ store: supabaseTenantStore });
