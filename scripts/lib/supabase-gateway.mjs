// The Supabase side of the operator scripts. The admin client is injected so
// onboarding and import stay testable without a project; no method logs the
// service key, the project URL or a generated link except the link the operator
// must forward.
const PAGE = 1000;
const INSERT_CHUNK = 100;

function fail(error, fallback) {
  throw new Error(error?.message || fallback);
}

export function supabaseGateway(admin, { siteUrl = '' } = {}) {
  if (!admin) throw new Error('A Supabase admin client is required.');

  return {
    async findTenant(slug) {
      const { data, error } = await admin
        .from('tenants')
        .select('id,slug,name,status')
        .eq('slug', slug)
        .maybeSingle();
      if (error) fail(error, 'Could not read the tenant.');
      return data ?? null;
    },

    async createTenant(row) {
      const { error } = await admin.from('tenants').insert(row);
      if (error) fail(error, 'Could not create the tenant.');
    },

    async updateTenantSettings(id, settings) {
      const { error } = await admin
        .from('tenants')
        .update({ settings, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) fail(error, 'Could not update the tenant settings.');
    },

    async inviteOwner({ email }) {
      const redirectTo = siteUrl ? `${siteUrl.replace(/\/+$/, '')}/accept-invite` : undefined;
      const { data, error } = await admin.auth.admin.generateLink({
        type: 'invite',
        email,
        options: redirectTo ? { redirectTo } : undefined,
      });
      if (error) {
        if (/already/i.test(error.message)) {
          throw new Error('An Auth account with that email already exists. Use a different owner email or invite it from the dashboard.');
        }
        fail(error, 'Could not create the owner invite.');
      }
      if (!data?.user?.id) throw new Error('The invite response did not include a user id.');
      return {
        userId: data.user.id,
        actionLink: data.properties?.action_link ?? null,
      };
    },

    async createOwnerProfile(row) {
      const { error } = await admin.from('users').insert(row);
      if (error) fail(error, 'Could not create the owner profile.');
    },

    async createMembership(row) {
      const { error } = await admin.from('memberships').insert(row);
      if (error) fail(error, 'Could not create the owner membership.');
    },

    async createHubRows(rows) {
      if (!rows.length) return;
      const { error } = await admin.from('hub_districts').insert(rows);
      if (error) fail(error, 'Could not create the hub territory rows.');
    },

    async createPipeline(row) {
      const { error } = await admin.from('ks_pipelines').insert(row);
      if (error) fail(error, 'Could not create the default pipeline.');
    },

    // Best effort, used only after a failed half-created tenant. Rows are
    // removed before the tenant because every tenant_id foreign key restricts
    // deletion. A failure here must not hide the original error.
    async cleanup({ tenantId = null, userId = null }) {
      const steps = [];
      if (tenantId) {
        steps.push(
          () => admin.from('ks_pipelines').delete().eq('tenant_id', tenantId),
          () => admin.from('hub_districts').delete().eq('tenant_id', tenantId),
        );
      }
      // The profile must go before the tenant: every tenant_id foreign key
      // restricts deletion.
      if (userId) steps.push(() => admin.from('users').delete().eq('id', userId));
      if (tenantId) steps.push(() => admin.from('tenants').delete().eq('id', tenantId));
      if (userId) steps.push(() => admin.auth.admin.deleteUser(userId));

      let firstError = null;
      for (const step of steps) {
        const { error } = await step();
        if (error && !firstError) firstError = error;
      }
      if (firstError) throw new Error(firstError.message);
    },

    async centreIdentities(tenantId) {
      const rows = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await admin
          .from('b2b_partners')
          .select('name,district')
          .eq('tenant_id', tenantId)
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) fail(error, 'Could not read the tenant centres.');
        rows.push(...(data ?? []));
        if (!data || data.length < PAGE) return rows;
      }
    },

    // b2b_partners has no is_placeholder column; imported rows are real rows.
    // The placement of every row under the resolved tenant id is what makes the
    // import tenant-scoped.
    async insertCentres(rows) {
      for (let index = 0; index < rows.length; index += INSERT_CHUNK) {
        const chunk = rows.slice(index, index + INSERT_CHUNK);
        const { error } = await admin.from('b2b_partners').insert(chunk);
        if (error) fail(error, 'Could not insert the accepted centre rows.');
      }
      return rows.length;
    },
  };
}
