import { createTenantConfigHandler } from './_config.js';
import { supabaseTenantStore } from './_store.js';

// GET /api/tenant/config — see api/tenant/_config.js for the resolution order.
export default createTenantConfigHandler({ store: supabaseTenantStore });
