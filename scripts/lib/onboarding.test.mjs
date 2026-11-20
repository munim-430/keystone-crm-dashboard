import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PIPELINE,
  NEUTRAL_PRIMARY_COLOR,
  describePlan,
  onboardingPlan,
  onboardTenant,
  validateHubs,
  validateOnboarding,
  validateSettings,
} from './onboarding.mjs';

const VALID = {
  slug: 'northwind',
  name: 'Northwind Group',
  ownerEmail: 'owner@northwind.example',
  ownerName: 'Northwind Owner',
};

function fakeGateway({ existing = null, failOn = null } = {}) {
  const calls = [];
  const record = (name, payload) => {
    calls.push({ name, payload });
    if (failOn === name) throw new Error(`${name} failed`);
  };

  return {
    calls,
    names: () => calls.map((call) => call.name),
    async findTenant(slug) {
      calls.push({ name: 'findTenant', payload: slug });
      return existing;
    },
    async inviteOwner(payload) {
      record('inviteOwner', payload);
      return { userId: 'auth-owner-1', actionLink: 'https://staging.example/accept-invite#token' };
    },
    async createTenant(row) { record('createTenant', row); },
    async createOwnerProfile(row) { record('createOwnerProfile', row); },
    async createMembership(row) { record('createMembership', row); },
    async createHubRows(rows) { record('createHubRows', rows); },
    async createPipeline(row) { record('createPipeline', row); },
    async updateTenantSettings(id, settings) { record('updateTenantSettings', { id, settings }); },
    async cleanup(payload) { record('cleanup', payload); },
  };
}

describe('validateOnboarding', () => {
  it('accepts the minimal neutral tenant and fills every settings key', () => {
    const check = validateOnboarding(VALID);

    expect(check.ok).toBe(true);
    expect(check.value.settings).toEqual({
      brandName: 'Northwind Group',
      legalName: 'Northwind Group',
      logo: null,
      mark: null,
      favicon: null,
      primaryColor: NEUTRAL_PRIMARY_COLOR,
      corridors: [],
      stage1Fee: null,
      stage2Fee: null,
      currency: 'BDT',
      contact: {},
    });
    expect(check.value.hubs).toEqual([]);
  });

  it('rejects a slug, name and owner that cannot be used', () => {
    const check = validateOnboarding({
      slug: 'Northwind_Group',
      name: 'N',
      ownerEmail: 'not-an-email',
      ownerName: 'X',
    });

    expect(check.ok).toBe(false);
    expect(check.errors.join(' ')).toMatch(/slug/);
    expect(check.errors.join(' ')).toMatch(/--name/);
    expect(check.errors.join(' ')).toMatch(/owner-email/);
    expect(check.errors.join(' ')).toMatch(/owner-name/);
  });

  it('accepts a full settings file and keeps unknown keys out', () => {
    const check = validateSettings({
      brandName: 'Acme Academy',
      legalName: 'Acme Overseas Ltd',
      logo: '/brand/acme.png',
      mark: 'https://cdn.example/acme-mark.png',
      favicon: '/brand/favicon.ico',
      primaryColor: '#123ABC',
      corridors: ['Germany', 'Poland'],
      stage1Fee: '25000',
      stage2Fee: 150000,
      currency: 'eur',
      contact: { phone: '+49 30 123456', email: 'Hello@Acme.Example', address: '1 Harbour Road' },
    }, { name: 'Acme' });

    expect(check.ok).toBe(true);
    expect(check.value).toMatchObject({
      brandName: 'Acme Academy',
      primaryColor: '#123ABC',
      corridors: ['Germany', 'Poland'],
      stage1Fee: 25000,
      stage2Fee: 150000,
      currency: 'EUR',
      contact: { phone: '+49 30 123456', email: 'hello@acme.example', address: '1 Harbour Road' },
    });
  });

  it('rejects a mistyped key, a bad colour, a negative fee and an unsafe logo', () => {
    const check = validateSettings({
      brandNam: 'Typo',
      primaryColor: 'blue',
      stage1Fee: -1,
      logo: 'javascript:alert(1)',
      corridors: ['Germany', 'Germany'],
      contact: { fax: '123' },
    }, { name: 'Acme' });

    expect(check.ok).toBe(false);
    const errors = check.errors.join(' ');
    expect(errors).toMatch(/Unknown settings key: brandNam/);
    expect(errors).toMatch(/primaryColor/);
    expect(errors).toMatch(/stage1Fee/);
    expect(errors).toMatch(/logo/);
    expect(errors).toMatch(/Duplicate corridor/);
    expect(errors).toMatch(/Unknown contact key: fax/);
  });
});

describe('validateHubs', () => {
  it('accepts the object and row-list shapes', () => {
    expect(validateHubs({ CALLER_1: ['Cumilla', 'Feni'] }).value).toEqual([
      { hub: 'CALLER_1', district: 'Cumilla' },
      { hub: 'CALLER_1', district: 'Feni' },
    ]);
    expect(validateHubs([{ hub: 'caller_2', district: 'Rajshahi' }]).value).toEqual([
      { hub: 'CALLER_2', district: 'Rajshahi' },
    ]);
  });

  it('rejects ALL, a bad hub, a blank district and a duplicate pair', () => {
    const check = validateHubs({
      ALL: ['Dhaka'],
      CALLER_1: ['', 'Cumilla', 'cumilla'],
      'caller one': ['Feni'],
    });

    expect(check.ok).toBe(false);
    expect(check.errors.join(' ')).toMatch(/Hub must look like CALLER_1/);
    expect(check.errors.join(' ')).toMatch(/Duplicate hub territory/);
  });
});

describe('onboardingPlan', () => {
  it('starts a neutral active tenant with an invited owner and a real pipeline', () => {
    const check = validateOnboarding({
      ...VALID,
      hubs: { CALLER_1: ['Cumilla'] },
    });
    const plan = onboardingPlan(check.value, {
      tenantId: 'tenant-1',
      ownerUserId: 'owner-1',
      pipelineId: 'pipeline-1',
      now: new Date('2026-11-20T10:00:00.000Z'),
    });

    expect(plan.tenant).toMatchObject({ id: 'tenant-1', slug: 'northwind', status: 'active' });
    expect(plan.owner).toMatchObject({
      id: 'owner-1',
      auth_user_id: 'owner-1',
      email: 'owner@northwind.example',
      role: 'admin',
      hub: 'ALL',
      is_active: true,
      tenant_id: 'tenant-1',
      invited_at: '2026-11-20T10:00:00.000Z',
    });
    expect(plan.membership).toEqual({ tenant_id: 'tenant-1', user_id: 'owner-1', role: 'owner', status: 'invited' });
    expect(plan.hubs).toEqual([{ tenant_id: 'tenant-1', hub: 'CALLER_1', district: 'Cumilla' }]);
    expect(plan.pipeline).toMatchObject({ id: 'pipeline-1', tenant_id: 'tenant-1', name: DEFAULT_PIPELINE.name, is_placeholder: false });
  });

  it('describes the planned writes without a tenant-specific id', () => {
    const check = validateOnboarding(VALID);
    const lines = describePlan(onboardingPlan(check.value, {
      tenantId: 'tenant-1',
      ownerUserId: 'owner-1',
      pipelineId: 'pipeline-1',
    }));

    expect(lines.join('\n')).toContain('insert tenants');
    expect(lines.join('\n')).toContain('is_placeholder false');
    expect(lines.join('\n')).not.toContain('00000000-0000-0000-0000-000000000001');
  });
});

describe('onboardTenant', () => {
  it('refuses an existing slug without --update-settings and writes nothing', async () => {
    const gateway = fakeGateway({ existing: { id: 'tenant-existing', slug: 'northwind' } });
    const check = validateOnboarding(VALID);

    const result = await onboardTenant({ ...check.value, dryRun: false, updateSettings: false }, gateway);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('already exists');
    expect(result.error).toContain('--update-settings');
    expect(gateway.names()).toEqual(['findTenant']);
  });

  it('updates only settings with --update-settings', async () => {
    const gateway = fakeGateway({ existing: { id: 'tenant-existing', slug: 'northwind' } });
    const check = validateOnboarding(VALID);

    const result = await onboardTenant({ ...check.value, dryRun: false, updateSettings: true }, gateway);

    expect(result).toMatchObject({ ok: true, action: 'update-settings', tenantId: 'tenant-existing' });
    expect(gateway.names()).toEqual(['findTenant', 'updateTenantSettings']);
    expect(gateway.calls[1].payload.settings.brandName).toBe('Northwind Group');
  });

  it('writes nothing in a dry run', async () => {
    const gateway = fakeGateway();
    const check = validateOnboarding({ ...VALID, hubs: { CALLER_1: ['Cumilla'] } });

    const result = await onboardTenant({ ...check.value, dryRun: true, updateSettings: false }, gateway);

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.writes.join('\n')).toContain('insert hub_districts: 1 row(s)');
    expect(gateway.names()).toEqual(['findTenant']);
  });

  it('creates the tenant, owner, hubs and pipeline in order', async () => {
    const gateway = fakeGateway();
    const check = validateOnboarding({ ...VALID, hubs: { CALLER_1: ['Cumilla', 'Feni'] } });

    const result = await onboardTenant({ ...check.value, dryRun: false, updateSettings: false }, gateway);

    expect(result.ok).toBe(true);
    expect(result.actionLink).toContain('/accept-invite');
    expect(result.emailSent).toBe(false);
    expect(gateway.names()).toEqual([
      'findTenant',
      'inviteOwner',
      'createTenant',
      'createOwnerProfile',
      'createMembership',
      'createHubRows',
      'createPipeline',
    ]);
    expect(gateway.calls[3].payload.id).toBe('auth-owner-1');
    expect(gateway.calls[4].payload).toMatchObject({ user_id: 'auth-owner-1', role: 'owner', status: 'invited' });
    expect(gateway.calls[5].payload).toHaveLength(2);
    expect(gateway.calls[6].payload.is_placeholder).toBe(false);
  });

  it('cleans up a half-created tenant when a later write fails', async () => {
    const gateway = fakeGateway({ failOn: 'createPipeline' });
    const check = validateOnboarding(VALID);

    await expect(onboardTenant({ ...check.value, dryRun: false, updateSettings: false }, gateway))
      .rejects.toThrow('createPipeline failed');

    const cleanup = gateway.calls.find((call) => call.name === 'cleanup');
    expect(cleanup.payload).toEqual({
      tenantId: gateway.calls.find((call) => call.name === 'createTenant').payload.id,
      userId: 'auth-owner-1',
    });
  });
});
