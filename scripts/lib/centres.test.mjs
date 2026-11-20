import { describe, expect, it } from 'vitest';
import { buildCentrePlan, importCentres, parseCentreCsv, validateCentreRow } from './centres.mjs';

const CSV = [
  'name,district,phone,url,status,priority',
  'Acme, Dhaka,+8801700000000,https://acme.example,eager,High',
  'Beta,Feni,,,follow-up,low',
].join('\n');

function fakeGateway({ tenant = { id: 'tenant-a', slug: 'acme', name: 'Acme', status: 'active' }, existing = [] } = {}) {
  const calls = [];
  return {
    calls,
    async findTenant(slug) {
      calls.push(['findTenant', slug]);
      return tenant;
    },
    async centreIdentities(tenantId) {
      calls.push(['centreIdentities', tenantId]);
      return existing;
    },
    async insertCentres(rows) {
      calls.push(['insertCentres', rows]);
      return rows.length;
    },
  };
}

function ids() {
  let next = 0;
  return () => {
    next += 1;
    return `centre-${next}`;
  };
}

describe('parseCentreCsv', () => {
  it('maps the header, trims cells and reports unknown columns', () => {
    const parsed = parseCentreCsv('name,district,phone,url,status,priority,email\nAcme,Dhaka,+8801700000000,https://acme.example,eager,High,a@b.example\n');
    expect(parsed.ok).toBe(true);
    expect(parsed.unknownColumns).toEqual(['email']);
    expect(parsed.rows[0]).toMatchObject({
      line: 2,
      name: 'Acme',
      district: 'Dhaka',
      status: 'eager',
      priority: 'High',
    });
  });

  it('keeps a comma inside a quoted name', () => {
    const parsed = parseCentreCsv('name,district\n"Acme, Dhanmondi",Dhaka\n');
    expect(parsed.rows[0]).toMatchObject({ name: 'Acme, Dhanmondi', district: 'Dhaka' });
  });

  it('rejects a file without the required columns', () => {
    const parsed = parseCentreCsv('centre,area\nAcme,Dhaka\n');
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toMatch(/Missing required column/);
  });

  it('skips blank lines', () => {
    const parsed = parseCentreCsv('name,district\nAcme,Dhaka\n\n\nBeta,Feni\n');
    expect(parsed.rows.map((row) => row.name)).toEqual(['Acme', 'Beta']);
    expect(parsed.rows.map((row) => row.line)).toEqual([2, 5]);
  });
});

describe('validateCentreRow', () => {
  it('normalises aliases and defaults', () => {
    expect(validateCentreRow({ name: ' Acme ', district: 'Dhaka', status: 'Follow Up', priority: 'medium' })).toMatchObject({
      ok: true,
      value: { name: 'Acme', district: 'Dhaka', status: 'follow_up', priority: 'Medium' },
    });
    expect(validateCentreRow({ name: 'Acme', district: 'Dhaka' }).value).toMatchObject({ status: 'new', priority: 'Medium' });
  });

  it('collects every reason a row is unusable', () => {
    const check = validateCentreRow({
      name: '',
      district: '',
      phone: 'call me',
      url: 'javascript:alert(1)',
      status: 'hot',
      priority: 'urgent',
    });

    expect(check.ok).toBe(false);
    const reasons = check.reasons.join(' ');
    expect(reasons).toMatch(/name is required/);
    expect(reasons).toMatch(/district is required/);
    expect(reasons).toMatch(/phone/);
    expect(reasons).toMatch(/url must start with/);
    expect(reasons).toMatch(/status must be one of/);
    expect(reasons).toMatch(/priority/);
  });
});

describe('buildCentrePlan', () => {
  it('accepts valid rows and rejects a duplicate within the file', () => {
    const parsed = parseCentreCsv('name,district\nAcme,Dhaka\nACME,dhaka\nBeta,Feni\n');
    const plan = buildCentrePlan({ rows: parsed.rows, tenantId: 'tenant-a', makeId: ids() });

    expect(plan.accepted).toHaveLength(2);
    expect(plan.accepted.map((entry) => entry.row.id)).toEqual(['centre-1', 'centre-2']);
    expect(plan.rejected).toEqual([
      { line: 3, reasons: ['Duplicate of line 2 in this file.'] },
    ]);
  });

  it('rejects a row that already exists for the tenant, case-insensitively', () => {
    const parsed = parseCentreCsv('name,district\nACME,dhaka\n');
    const plan = buildCentrePlan({
      rows: parsed.rows,
      existing: [{ name: 'Acme', district: 'Dhaka' }],
      tenantId: 'tenant-a',
      makeId: ids(),
    });

    expect(plan.accepted).toEqual([]);
    expect(plan.rejected[0].reasons).toEqual(['Already exists for this tenant.']);
  });

  it('does not let a rejected earlier row block a later valid one', () => {
    const parsed = parseCentreCsv('name,district\n,Dhaka\nAcme,Dhaka\n');
    const plan = buildCentrePlan({ rows: parsed.rows, tenantId: 'tenant-a', makeId: ids() });

    expect(plan.rejected).toHaveLength(1);
    expect(plan.accepted).toHaveLength(1);
    expect(plan.accepted[0].row.name).toBe('Acme');
  });
});

describe('importCentres', () => {
  it('writes nothing in a dry run', async () => {
    const gateway = fakeGateway();
    const parsed = parseCentreCsv(CSV);

    const result = await importCentres({
      tenantSlug: 'acme',
      rows: parsed.rows,
      gateway,
      dryRun: true,
      makeId: ids(),
    });

    expect(result.ok).toBe(true);
    expect(result.inserted).toBe(0);
    expect(result.plan.accepted).toHaveLength(2);
    expect(gateway.calls.map((call) => call[0])).toEqual(['findTenant', 'centreIdentities']);
  });

  it('inserts accepted rows under the resolved tenant id and reports rejects', async () => {
    const gateway = fakeGateway();
    const parsed = parseCentreCsv(`${CSV}\n,Sylhet,,,eager,High\n`);

    const result = await importCentres({
      tenantSlug: 'acme',
      rows: parsed.rows,
      gateway,
      dryRun: false,
      makeId: ids(),
    });

    expect(result.ok).toBe(true);
    expect(result.inserted).toBe(2);
    expect(result.plan.rejected).toEqual([{ line: 4, reasons: ['name is required.'] }]);
    const inserted = gateway.calls.find((call) => call[0] === 'insertCentres')[1];
    expect(inserted).toHaveLength(2);
    for (const row of inserted) {
      expect(row.tenant_id).toBe('tenant-a');
      expect(row).not.toHaveProperty('is_placeholder');
      expect(row).not.toHaveProperty('tenant_id', '00000000-0000-0000-0000-000000000001');
    }
  });

  it('refuses a missing or suspended tenant before reading centres', async () => {
    const missing = await importCentres({
      tenantSlug: 'nope',
      rows: [],
      gateway: fakeGateway({ tenant: null }),
    });
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/No tenant/);

    const suspended = await importCentres({
      tenantSlug: 'acme',
      rows: [],
      gateway: fakeGateway({ tenant: { id: 'tenant-a', slug: 'acme', status: 'suspended' } }),
    });
    expect(suspended.ok).toBe(false);
    expect(suspended.error).toMatch(/suspended/);
  });
});
