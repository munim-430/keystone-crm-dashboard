import { canManage, type Role } from '../../shared/roles.js';

// Services and candidate files: the pure half of ticket 11.
//
// Everything here is dependency-free so the two pages, the API wrapper and the
// unit tests share one description of what a service, a candidate file and a
// writable value are. The database check constraints own the enum lists: a form
// offers exactly these values, and validation rejects anything else before a
// request is made.

// The database check on ks_candidate_files.stage.
export const FILE_STAGES = ['lead', 'application', 'offer', 'visa', 'enrolled', 'cancelled'] as const;
export type FileStage = (typeof FILE_STAGES)[number];

// The database check on ks_candidate_files.payment_status.
export const PAYMENT_STATUSES = ['unpaid', 'partial', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

// Suggested currency codes. The column is free text with no check, so the form
// offers a short list rather than free text; validation still accepts any
// three-letter code so an existing row is never corrupted on load.
export const SERVICE_CURRENCIES = ['BDT', 'USD', 'EUR', 'GBP', 'MYR', 'KRW'] as const;

export type Tone = 'green' | 'yellow' | 'blue' | 'red';

export const FILE_STAGE_META: Record<FileStage, { label: string; tone: Tone }> = {
  lead: { label: 'Lead', tone: 'blue' },
  application: { label: 'Application', tone: 'blue' },
  offer: { label: 'Offer', tone: 'yellow' },
  visa: { label: 'Visa', tone: 'yellow' },
  enrolled: { label: 'Enrolled', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

export const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; tone: Tone }> = {
  unpaid: { label: 'Unpaid', tone: 'red' },
  partial: { label: 'Partial', tone: 'yellow' },
  paid: { label: 'Paid', tone: 'green' },
};

export interface Service {
  id: string;
  name: string;
  corridor: string;
  description: string;
  stage1Fee: number;
  stage2Fee: number;
  currency: string;
  active: boolean;
  isPlaceholder: boolean;
}

export interface CandidateFile {
  id: string;
  fileNo: string;
  candidateName: string;
  phone: string;
  serviceId: string | null;
  corridor: string;
  stage: FileStage | null;
  stage1Fee: number;
  stage2Fee: number;
  currency: string;
  paymentStatus: PaymentStatus | null;
  owner: string;
  notes: string;
  isPlaceholder: boolean;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface ServiceDraft {
  name: string;
  corridor: string;
  description: string;
  stage1Fee: string | number;
  stage2Fee: string | number;
  currency: string;
  active: boolean;
}

export interface ValidService {
  name: string;
  corridor: string;
  description: string;
  stage1Fee: number;
  stage2Fee: number;
  currency: string;
  active: boolean;
}

export interface CandidateDraft {
  fileNo: string;
  candidateName: string;
  phone: string;
  serviceId: string;
  corridor: string;
  stage: string;
  stage1Fee: string | number;
  stage2Fee: string | number;
  currency: string;
  paymentStatus: string;
  owner: string;
  notes: string;
}

export interface ValidCandidateFile {
  fileNo: string;
  candidateName: string;
  phone: string;
  serviceId: string | null;
  corridor: string;
  stage: FileStage;
  stage1Fee: number;
  stage2Fee: number;
  currency: string;
  paymentStatus: PaymentStatus;
  owner: string;
  notes: string;
}

export interface ServiceInsertPayload {
  tenant_id: string;
  name: string;
  corridor: string;
  description: string;
  stage1_fee: number;
  stage2_fee: number;
  currency: string;
  active: boolean;
  is_placeholder: false;
}

export type ServiceUpdatePayload = Omit<ServiceInsertPayload, 'tenant_id' | 'is_placeholder'>;

export interface CandidateInsertPayload {
  tenant_id: string;
  file_no: string;
  candidate_name: string;
  phone: string;
  service_id: string | null;
  corridor: string;
  stage: FileStage;
  stage1_fee: number;
  stage2_fee: number;
  currency: string;
  payment_status: PaymentStatus;
  owner: string;
  notes: string;
  is_placeholder: false;
}

export type CandidateUpdatePayload = Omit<CandidateInsertPayload, 'tenant_id' | 'is_placeholder'> & {
  updated_at: string;
};

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

// The numeric(12,2) ceiling: ten integer digits and two decimals.
export const MAX_FEE = 9_999_999_999.99;

const text = (value: unknown): string => (value == null ? '' : String(value).trim());

const dateOrNull = (value: unknown): Date | null => {
  const raw = text(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

const bool = (value: unknown): boolean => value === true;

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

// A fee arrives from a form as a string. Blank means zero: a lead can exist
// before its Stage 1 fee is decided. Commas are accepted because a fee is often
// pasted from a quote ("20,000").
export function parseFee(value: unknown): number | null {
  if (value == null) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? round2(value) : null;
  const raw = String(value).trim().replace(/,/g, '');
  if (!raw) return 0;
  const number = Number(raw);
  return Number.isFinite(number) ? round2(number) : null;
}

// A currency is a short uppercase code. The form offers the tenant's common
// codes, but any three ASCII letters pass so an existing row stays editable.
export function normalizeCurrency(value: unknown): string | null {
  const raw = text(value).toUpperCase();
  return /^[A-Z]{3}$/.test(raw) ? raw : null;
}

export function normalizeFileStage(value: unknown): FileStage | null {
  const raw = text(value).toLowerCase();
  return (FILE_STAGES as readonly string[]).includes(raw) ? (raw as FileStage) : null;
}

export function normalizePaymentStatus(value: unknown): PaymentStatus | null {
  const raw = text(value).toLowerCase();
  return (PAYMENT_STATUSES as readonly string[]).includes(raw) ? (raw as PaymentStatus) : null;
}

export function fileStageLabel(value: FileStage | null): string {
  return value ? FILE_STAGE_META[value].label : 'Stage unknown';
}

export function paymentStatusLabel(value: PaymentStatus | null): string {
  return value ? PAYMENT_STATUS_META[value].label : 'Payment not set';
}

function validateFees(
  stage1: unknown,
  stage2: unknown,
): Validated<{ stage1Fee: number; stage2Fee: number }> {
  const stage1Fee = parseFee(stage1);
  if (stage1Fee === null) return { ok: false, error: 'Stage 1 fee must be a number.' };
  if (stage1Fee < 0) return { ok: false, error: 'Stage 1 fee cannot be negative.' };
  if (stage1Fee > MAX_FEE) return { ok: false, error: 'Stage 1 fee is larger than the database allows.' };

  const stage2Fee = parseFee(stage2);
  if (stage2Fee === null) return { ok: false, error: 'Stage 2 fee must be a number.' };
  if (stage2Fee < 0) return { ok: false, error: 'Stage 2 fee cannot be negative.' };
  if (stage2Fee > MAX_FEE) return { ok: false, error: 'Stage 2 fee is larger than the database allows.' };

  return { ok: true, value: { stage1Fee, stage2Fee } };
}

export function validateService(draft: ServiceDraft): Validated<ValidService> {
  const name = text(draft.name);
  if (!name) return { ok: false, error: 'Add the service name before saving.' };

  const fees = validateFees(draft.stage1Fee, draft.stage2Fee);
  if (!fees.ok) return fees;

  const currency = normalizeCurrency(draft.currency);
  if (!currency) return { ok: false, error: 'Choose a three-letter currency code.' };

  return {
    ok: true,
    value: {
      name,
      corridor: text(draft.corridor),
      description: text(draft.description),
      stage1Fee: fees.value.stage1Fee,
      stage2Fee: fees.value.stage2Fee,
      currency,
      active: draft.active !== false,
    },
  };
}

export function validateCandidateFile(draft: CandidateDraft): Validated<ValidCandidateFile> {
  const fileNo = text(draft.fileNo);
  if (!fileNo) return { ok: false, error: 'Add the file number before saving.' };

  const candidateName = text(draft.candidateName);
  if (!candidateName) return { ok: false, error: 'Add the candidate name before saving.' };

  const stage = normalizeFileStage(draft.stage);
  if (!stage) return { ok: false, error: 'Choose a stage from the list.' };

  const paymentStatus = normalizePaymentStatus(draft.paymentStatus);
  if (!paymentStatus) return { ok: false, error: 'Choose a payment status from the list.' };

  const fees = validateFees(draft.stage1Fee, draft.stage2Fee);
  if (!fees.ok) return fees;

  const currency = normalizeCurrency(draft.currency);
  if (!currency) return { ok: false, error: 'Choose a three-letter currency code.' };

  return {
    ok: true,
    value: {
      fileNo,
      candidateName,
      phone: text(draft.phone),
      serviceId: text(draft.serviceId) || null,
      corridor: text(draft.corridor),
      stage,
      stage1Fee: fees.value.stage1Fee,
      stage2Fee: fees.value.stage2Fee,
      currency,
      paymentStatus,
      owner: text(draft.owner),
      notes: text(draft.notes),
    },
  };
}

// Inserts carry the active tenant explicitly. The tenancy migration points the
// column default at the deployment's first tenant, so relying on it would
// silently write a new tenant's first row into the wrong tenant. is_placeholder
// is always false: a row created through the UI is real, and the seeded samples
// keep their own flag.
export function serviceInsertPayload(value: ValidService, tenantId: string): ServiceInsertPayload {
  return {
    tenant_id: tenantId,
    name: value.name,
    corridor: value.corridor,
    description: value.description,
    stage1_fee: value.stage1Fee,
    stage2_fee: value.stage2Fee,
    currency: value.currency,
    active: value.active,
    is_placeholder: false,
  };
}

// An update never sends tenant_id or is_placeholder. The policy's WITH CHECK
// keeps the row in the caller's tenant, and the sample flag belongs to the row,
// not to the edit.
export function serviceUpdatePayload(value: ValidService): ServiceUpdatePayload {
  return {
    name: value.name,
    corridor: value.corridor,
    description: value.description,
    stage1_fee: value.stage1Fee,
    stage2_fee: value.stage2Fee,
    currency: value.currency,
    active: value.active,
  };
}

export function candidateInsertPayload(value: ValidCandidateFile, tenantId: string): CandidateInsertPayload {
  return {
    tenant_id: tenantId,
    file_no: value.fileNo,
    candidate_name: value.candidateName,
    phone: value.phone,
    service_id: value.serviceId,
    corridor: value.corridor,
    stage: value.stage,
    stage1_fee: value.stage1Fee,
    stage2_fee: value.stage2Fee,
    currency: value.currency,
    payment_status: value.paymentStatus,
    owner: value.owner,
    notes: value.notes,
    is_placeholder: false,
  };
}

export function candidateUpdatePayload(
  value: ValidCandidateFile,
  updatedAt: string = new Date().toISOString(),
): CandidateUpdatePayload {
  return {
    file_no: value.fileNo,
    candidate_name: value.candidateName,
    phone: value.phone,
    service_id: value.serviceId,
    corridor: value.corridor,
    stage: value.stage,
    stage1_fee: value.stage1Fee,
    stage2_fee: value.stage2Fee,
    currency: value.currency,
    payment_status: value.paymentStatus,
    owner: value.owner,
    notes: value.notes,
    updated_at: updatedAt,
  };
}

export function normalizeService(row: Record<string, unknown>): Service {
  return {
    id: text(row.id),
    name: text(row.name) || 'Untitled service',
    corridor: text(row.corridor),
    description: text(row.description),
    stage1Fee: parseFee(row.stage1_fee) ?? 0,
    stage2Fee: parseFee(row.stage2_fee) ?? 0,
    // An unreadable currency is left blank rather than guessed: another tenant
    // must never inherit this deployment's currency.
    currency: normalizeCurrency(row.currency) ?? '',
    active: row.active !== false,
    isPlaceholder: bool(row.is_placeholder),
  };
}

export function normalizeCandidateFile(row: Record<string, unknown>): CandidateFile {
  return {
    id: text(row.id),
    fileNo: text(row.file_no),
    candidateName: text(row.candidate_name) || 'Unnamed candidate',
    phone: text(row.phone),
    serviceId: text(row.service_id) || null,
    corridor: text(row.corridor),
    stage: normalizeFileStage(row.stage),
    stage1Fee: parseFee(row.stage1_fee) ?? 0,
    stage2Fee: parseFee(row.stage2_fee) ?? 0,
    currency: normalizeCurrency(row.currency) ?? '',
    paymentStatus: normalizePaymentStatus(row.payment_status),
    owner: text(row.owner),
    notes: text(row.notes),
    isPlaceholder: bool(row.is_placeholder),
    createdAt: dateOrNull(row.created_at),
    updatedAt: dateOrNull(row.updated_at),
  };
}

// Active services first, then alphabetical: a deactivated service is still a
// record, but it must not sit above the ones a file can use today.
export function sortServices(services: Service[]): Service[] {
  return [...services].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}

// Newest candidate file first, so a row created from the form appears at the
// top of the list on the next read.
export function sortCandidateFiles(files: CandidateFile[]): CandidateFile[] {
  return [...files].sort(
    (a, b) =>
      (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0) ||
      b.fileNo.localeCompare(a.fileNo) ||
      a.id.localeCompare(b.id),
  );
}

function matches(query: string, haystack: Array<string | null | undefined>): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  const joined = haystack.filter(Boolean).join(' ').toLowerCase();
  return term.split(/\s+/).filter(Boolean).every((part) => joined.includes(part));
}

export function filterServices(services: Service[], query: string): Service[] {
  return services.filter((service) =>
    matches(query, [service.name, service.corridor, service.description, service.currency]),
  );
}

export function filterCandidateFiles(files: CandidateFile[], query: string): CandidateFile[] {
  return files.filter((file) =>
    matches(query, [
      file.fileNo,
      file.candidateName,
      file.phone,
      file.corridor,
      file.owner,
      file.notes,
      fileStageLabel(file.stage),
      paymentStatusLabel(file.paymentStatus),
    ]),
  );
}

export function formatFee(amount: number, currency: string): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const formatted = value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return currency ? `${currency} ${formatted}` : formatted;
}

// The select's option list. An existing row whose code is outside the suggested
// list keeps its code as an extra option, so loading and saving an old row does
// not silently change its currency.
export function currencyOptions(current: string): string[] {
  const options: string[] = [...SERVICE_CURRENCIES];
  const code = normalizeCurrency(current);
  if (code && !options.includes(code)) options.push(code);
  return options;
}

export interface CatalogWriteError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

export type CatalogKind = 'service' | 'candidate';

// PostgREST speaks in SQLSTATE codes. 42501 is a policy denial; a unique file
// number is 23505. Both must read as a sentence a person can act on, never as a
// silent success. An UPDATE or DELETE that changes zero rows is the other denial
// shape and is handled in the API module, which can see the row count.
export function describeWriteError(error: CatalogWriteError | null | undefined, kind: CatalogKind): string {
  const code = text(error?.code);
  const message = text(error?.message);

  if (code === '42501') {
    return 'The server denied this change. Ask an owner or admin to make it.';
  }
  if (code === '23505') {
    return kind === 'candidate'
      ? 'A candidate file with that file number already exists. Choose another file number.'
      : 'That service already exists.';
  }
  if (code === '23503') {
    return kind === 'candidate'
      ? 'The selected service no longer exists. Choose another service.'
      : 'That change points at a record that no longer exists.';
  }
  if (code === '23514') {
    return message || 'The database rejected a value in this change.';
  }
  return message || 'Could not save the change. Try again.';
}

// Role gate. The ticket 05 matrix is the authority: only owner and admin hold a
// write policy on ks_services and ks_candidate_files. The pages use this same
// gate to render (or omit) every mutation control, so a caller or viewer is
// never offered a write that the server would deny.
export function canManageCatalog(role: Role | null): boolean {
  return canManage(role);
}
