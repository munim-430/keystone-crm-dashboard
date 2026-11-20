import { describe, expect, it } from 'vitest';
import {
  canManageCatalog,
  candidateInsertPayload,
  candidateUpdatePayload,
  currencyOptions,
  describeWriteError,
  FILE_STAGES,
  fileStageLabel,
  filterCandidateFiles,
  filterServices,
  formatFee,
  normalizeCandidateFile,
  normalizeCurrency,
  normalizeService,
  PAYMENT_STATUSES,
  paymentStatusLabel,
  parseFee,
  SERVICE_CURRENCIES,
  serviceInsertPayload,
  serviceUpdatePayload,
  sortCandidateFiles,
  sortServices,
  validateCandidateFile,
  validateService,
  type CandidateDraft,
  type CandidateFile,
  type Service,
  type ServiceDraft,
} from './catalog';

const serviceDraft = (overrides: Partial<ServiceDraft> = {}): ServiceDraft => ({
  name: 'South Cyprus — Degree',
  corridor: 'South Cyprus',
  description: 'Private university degree, MOI accepted.',
  stage1Fee: '20000',
  stage2Fee: '250,000',
  currency: 'bdt',
  active: true,
  ...overrides,
});

const candidateDraft = (overrides: Partial<CandidateDraft> = {}): CandidateDraft => ({
  fileNo: ' KS-2026-0011 ',
  candidateName: ' Rafiul Islam ',
  phone: ' +8801711000011 ',
  serviceId: '',
  corridor: 'South Cyprus',
  stage: 'visa',
  stage1Fee: '20000',
  stage2Fee: '250000',
  currency: 'eur',
  paymentStatus: 'partial',
  owner: 'Hasibul Munim',
  notes: ' Entry permit received. ',
  ...overrides,
});

describe('validateService', () => {
  it('requires a service name', () => {
    for (const name of ['', '   ']) {
      const result = validateService(serviceDraft({ name }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/service name/i);
    }
  });

  it('rejects a negative fee on either stage', () => {
    const stage1 = validateService(serviceDraft({ stage1Fee: '-1' }));
    expect(stage1.ok).toBe(false);
    if (!stage1.ok) expect(stage1.error).toBe('Stage 1 fee cannot be negative.');

    const stage2 = validateService(serviceDraft({ stage2Fee: -250000 }));
    expect(stage2.ok).toBe(false);
    if (!stage2.ok) expect(stage2.error).toBe('Stage 2 fee cannot be negative.');
  });

  it('rejects a fee that is not a number', () => {
    const result = validateService(serviceDraft({ stage1Fee: 'twenty thousand' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Stage 1 fee must be a number/);
  });

  it('rejects a currency that is not a three-letter code', () => {
    const result = validateService(serviceDraft({ currency: 'Taka' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/currency/i);
  });

  it('accepts a valid service, trims text, parses comma fees and normalises the currency', () => {
    const result = validateService(
      serviceDraft({ name: '  Hungary — Degree ', corridor: ' Hungary ', description: '  Schengen.  ', currency: ' eur ' }),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Hungary — Degree',
        corridor: 'Hungary',
        description: 'Schengen.',
        stage1Fee: 20000,
        stage2Fee: 250000,
        currency: 'EUR',
        active: true,
      },
    });
  });

  it('keeps a deactivated service deactivated', () => {
    const result = validateService(serviceDraft({ active: false }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.active).toBe(false);
  });

  it('treats a blank fee as zero rather than an error', () => {
    const result = validateService(serviceDraft({ stage1Fee: '', stage2Fee: '  ' }));
    expect(result.ok).toBe(true);
    if (result.ok) expect([result.value.stage1Fee, result.value.stage2Fee]).toEqual([0, 0]);
  });
});

describe('validateCandidateFile', () => {
  it('rejects a missing file number', () => {
    const result = validateCandidateFile(candidateDraft({ fileNo: '   ' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/file number/i);
  });

  it('rejects a missing candidate name', () => {
    const result = validateCandidateFile(candidateDraft({ candidateName: '' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/candidate name/i);
  });

  it('rejects a stage the database does not define', () => {
    const result = validateCandidateFile(candidateDraft({ stage: 'hired' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/stage/i);
  });

  it('rejects a payment status the database does not define', () => {
    const result = validateCandidateFile(candidateDraft({ paymentStatus: 'half' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/payment status/i);
  });

  it('rejects a negative fee', () => {
    const result = validateCandidateFile(candidateDraft({ stage2Fee: '-5' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Stage 2 fee cannot be negative/);
  });

  it('accepts a valid file and normalises every field', () => {
    const result = validateCandidateFile(candidateDraft());
    expect(result).toEqual({
      ok: true,
      value: {
        fileNo: 'KS-2026-0011',
        candidateName: 'Rafiul Islam',
        phone: '+8801711000011',
        serviceId: null,
        corridor: 'South Cyprus',
        stage: 'visa',
        stage1Fee: 20000,
        stage2Fee: 250000,
        currency: 'EUR',
        paymentStatus: 'partial',
        owner: 'Hasibul Munim',
        notes: 'Entry permit received.',
      },
    });
  });

  it('links a service when one is chosen', () => {
    const result = validateCandidateFile(candidateDraft({ serviceId: ' service-1 ' }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.serviceId).toBe('service-1');
  });
});

describe('write payloads', () => {
  const service = validateService(serviceDraft());
  const candidate = validateCandidateFile(candidateDraft());
  if (!service.ok || !candidate.ok) throw new Error('fixtures must be valid');

  it('sends the active tenant and marks a new service real', () => {
    const payload = serviceInsertPayload(service.value, 'tenant-a');
    expect(payload).toMatchObject({
      tenant_id: 'tenant-a',
      name: 'South Cyprus — Degree',
      stage1_fee: 20000,
      stage2_fee: 250000,
      currency: 'BDT',
      active: true,
      is_placeholder: false,
    });
    expect(Object.keys(payload).sort()).toEqual([
      'active',
      'corridor',
      'currency',
      'description',
      'is_placeholder',
      'name',
      'stage1_fee',
      'stage2_fee',
      'tenant_id',
    ]);
  });

  it('never moves a service row on update', () => {
    const payload = serviceUpdatePayload(service.value);
    expect(payload).not.toHaveProperty('tenant_id');
    expect(payload).not.toHaveProperty('is_placeholder');
    expect(payload).toMatchObject({ name: 'South Cyprus — Degree', stage1_fee: 20000 });
  });

  it('sends the active tenant and marks a new candidate file real', () => {
    const payload = candidateInsertPayload(candidate.value, 'tenant-a');
    expect(payload).toMatchObject({
      tenant_id: 'tenant-a',
      file_no: 'KS-2026-0011',
      candidate_name: 'Rafiul Islam',
      service_id: null,
      stage: 'visa',
      payment_status: 'partial',
      currency: 'EUR',
      is_placeholder: false,
    });
    expect(Object.keys(payload).sort()).toEqual([
      'candidate_name',
      'corridor',
      'currency',
      'file_no',
      'is_placeholder',
      'notes',
      'owner',
      'payment_status',
      'phone',
      'service_id',
      'stage',
      'stage1_fee',
      'stage2_fee',
      'tenant_id',
    ]);
  });

  it('never moves a candidate row on update and stamps the edit time', () => {
    const payload = candidateUpdatePayload(candidate.value, '2026-11-21T10:00:00.000Z');
    expect(payload).not.toHaveProperty('tenant_id');
    expect(payload).not.toHaveProperty('is_placeholder');
    expect(payload.updated_at).toBe('2026-11-21T10:00:00.000Z');
    expect(payload).toMatchObject({ file_no: 'KS-2026-0011', stage: 'visa' });
  });
});

describe('normalizeService', () => {
  it('maps a database row with numeric fees and a known active flag', () => {
    const service = normalizeService({
      id: 's1',
      name: 'Hungary — Degree',
      corridor: 'Hungary',
      description: 'Schengen degree.',
      stage1_fee: '20000.00',
      stage2_fee: 300000,
      currency: 'eur',
      active: true,
      is_placeholder: true,
    });
    expect(service).toEqual({
      id: 's1',
      name: 'Hungary — Degree',
      corridor: 'Hungary',
      description: 'Schengen degree.',
      stage1Fee: 20000,
      stage2Fee: 300000,
      currency: 'EUR',
      active: true,
      isPlaceholder: true,
    });
  });

  it('keeps a row readable when fields are missing or unknown', () => {
    const service = normalizeService({ id: 's2', name: '', stage1_fee: null, currency: 'Taka' });
    expect(service.name).toBe('Untitled service');
    expect(service.stage1Fee).toBe(0);
    expect(service.currency).toBe('');
    expect(service.active).toBe(true);
    expect(service.isPlaceholder).toBe(false);
  });

  it('treats only an explicit false as inactive', () => {
    expect(normalizeService({ id: 's3', active: false }).active).toBe(false);
    expect(normalizeService({ id: 's4' }).active).toBe(true);
  });
});

describe('normalizeCandidateFile', () => {
  it('maps a database row to the UI shape', () => {
    const file = normalizeCandidateFile({
      id: 'f1',
      file_no: 'KS-2026-0001',
      candidate_name: 'Rafiul Islam',
      phone: '+8801711000001',
      service_id: null,
      corridor: 'South Cyprus',
      stage: 'visa',
      stage1_fee: '20000',
      stage2_fee: '250000.50',
      currency: 'BDT',
      payment_status: 'partial',
      owner: 'Hasibul Munim',
      notes: 'Waiting for OK to board.',
      is_placeholder: true,
      created_at: '2026-11-18T10:00:00Z',
      updated_at: '2026-11-20T09:00:00Z',
    });
    expect(file).toMatchObject({
      id: 'f1',
      fileNo: 'KS-2026-0001',
      candidateName: 'Rafiul Islam',
      serviceId: null,
      stage: 'visa',
      stage1Fee: 20000,
      stage2Fee: 250000.5,
      paymentStatus: 'partial',
      isPlaceholder: true,
      createdAt: new Date('2026-11-18T10:00:00Z'),
      updatedAt: new Date('2026-11-20T09:00:00Z'),
    });
  });

  it('falls back safely on an unknown enum', () => {
    const file = normalizeCandidateFile({
      id: 'f2',
      file_no: 'KS-2026-0099',
      candidate_name: 'Unknown Stage',
      stage: 'hired',
      payment_status: 'half',
      currency: 'Taka',
    });
    expect(file.stage).toBeNull();
    expect(file.paymentStatus).toBeNull();
    expect(fileStageLabel(file.stage)).toBe('Stage unknown');
    expect(paymentStatusLabel(file.paymentStatus)).toBe('Payment not set');
    expect(file.currency).toBe('');
    expect(file.createdAt).toBeNull();
  });
});

describe('role gating', () => {
  it('offers mutation controls to an owner and an admin', () => {
    expect(canManageCatalog('owner')).toBe(true);
    expect(canManageCatalog('admin')).toBe(true);
  });

  it('offers none to a caller, a viewer or a signed-out member', () => {
    expect(canManageCatalog('caller')).toBe(false);
    expect(canManageCatalog('viewer')).toBe(false);
    expect(canManageCatalog(null)).toBe(false);
  });
});

describe('describeWriteError', () => {
  it('reads a policy denial as a denial, never a success', () => {
    expect(describeWriteError({ code: '42501', message: 'new row violates row-level security policy' }, 'candidate')).toMatch(
      /denied this change/i,
    );
  });

  it('names the duplicate file number', () => {
    expect(describeWriteError({ code: '23505', message: 'duplicate key value' }, 'candidate')).toMatch(/file number/i);
    expect(describeWriteError({ code: '23505', message: 'duplicate key value' }, 'service')).toMatch(/service/i);
  });

  it('names a missing service on a candidate write', () => {
    expect(describeWriteError({ code: '23503', message: 'violates foreign key' }, 'candidate')).toMatch(
      /service no longer exists/i,
    );
  });

  it('falls back to the server message', () => {
    expect(describeWriteError({ code: 'XX000', message: 'Connection lost' }, 'service')).toBe('Connection lost');
    expect(describeWriteError(null, 'service')).toBe('Could not save the change. Try again.');
  });
});

describe('list helpers', () => {
  const service = (id: string, name: string, active: boolean): Service => ({
    id,
    name,
    corridor: '',
    description: '',
    stage1Fee: 0,
    stage2Fee: 0,
    currency: 'BDT',
    active,
    isPlaceholder: false,
  });

  const file = (id: string, fileNo: string, createdAt: Date | null, overrides: Partial<CandidateFile> = {}): CandidateFile => ({
    id,
    fileNo,
    candidateName: 'Candidate',
    phone: '',
    serviceId: null,
    corridor: '',
    stage: 'lead',
    stage1Fee: 0,
    stage2Fee: 0,
    currency: 'BDT',
    paymentStatus: 'unpaid',
    owner: '',
    notes: '',
    isPlaceholder: false,
    createdAt,
    updatedAt: null,
    ...overrides,
  });

  it('puts active services first and then sorts by name', () => {
    const sorted = sortServices([service('s3', 'Zeta', false), service('s1', 'Alpha', true), service('s2', 'Beta', true)]);
    expect(sorted.map((item) => item.id)).toEqual(['s1', 's2', 's3']);
  });

  it('puts the newest candidate file first', () => {
    const sorted = sortCandidateFiles([
      file('f1', 'KS-2026-0001', new Date('2026-11-01T00:00:00Z')),
      file('f2', 'KS-2026-0002', new Date('2026-11-20T00:00:00Z')),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['f2', 'f1']);
  });

  it('searches a file by number, name, owner and stage label', () => {
    const files = [
      file('f1', 'KS-2026-0001', null, { candidateName: 'Rafiul Islam', owner: 'Hasibul Munim', stage: 'visa' }),
      file('f2', 'KS-2026-0002', null, { candidateName: 'Nusrat Jahan', owner: 'Caller One', stage: 'offer' }),
    ];
    expect(filterCandidateFiles(files, 'rafiul').map((item) => item.id)).toEqual(['f1']);
    expect(filterCandidateFiles(files, 'visa').map((item) => item.id)).toEqual(['f1']);
    expect(filterCandidateFiles(files, 'caller one').map((item) => item.id)).toEqual(['f2']);
    expect(filterCandidateFiles(files, '   ')).toHaveLength(2);
  });

  it('searches a service by name and corridor', () => {
    const services = [
      { ...service('s1', 'Hungary — Degree', true), corridor: 'Hungary' },
      { ...service('s2', 'Croatia — Work permit', true), corridor: 'Croatia' },
    ];
    expect(filterServices(services, 'croatia').map((item) => item.id)).toEqual(['s2']);
  });
});

describe('form helpers', () => {
  it('formats a fee with its currency', () => {
    expect(formatFee(20000, 'BDT')).toBe('BDT 20,000');
    expect(formatFee(250000.5, 'EUR')).toBe('EUR 250,000.5');
    expect(formatFee(0, '')).toBe('0');
  });

  it('keeps an existing currency code as an option', () => {
    expect(currencyOptions('BDT')).toEqual([...SERVICE_CURRENCIES]);
    expect(currencyOptions('sgd')).toContain('SGD');
    expect(currencyOptions('')).toEqual([...SERVICE_CURRENCIES]);
  });

  it('reads a pasted fee and normalises a currency code', () => {
    expect(parseFee(' 20,000.506 ')).toBe(20000.51);
    expect(parseFee('')).toBe(0);
    expect(parseFee('-5')).toBe(-5);
    expect(parseFee('abc')).toBeNull();
    expect(normalizeCurrency(' bdt ')).toBe('BDT');
    expect(normalizeCurrency('Taka')).toBeNull();
  });

  it('keeps the enum lists aligned with the database checks', () => {
    expect(FILE_STAGES).toEqual(['lead', 'application', 'offer', 'visa', 'enrolled', 'cancelled']);
    expect(PAYMENT_STATUSES).toEqual(['unpaid', 'partial', 'paid']);
  });
});
