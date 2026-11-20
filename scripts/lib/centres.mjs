// CSV centre import: header mapping, per-row validation, duplicate detection
// within the file and against the tenant's existing rows, and a dry-run plan.
//
// b2b_partners is the table the dashboard and the 58 pages read. It has no
// is_placeholder column: that convention belongs to the ks_* modules, whose
// rows can be seeded. Every imported centre is a real row by construction.
import { randomUUID } from 'node:crypto';
import { parseCsv } from './csv.mjs';

export const CENTRE_COLUMNS = Object.freeze(['name', 'district', 'phone', 'url', 'status', 'priority']);
export const CENTRE_STATUSES = Object.freeze(['new', 'eager', 'follow_up', 'cold', 'rejected', 'partnered']);
const STATUS_SET = new Set(CENTRE_STATUSES);
const PRIORITIES = new Map([
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
]);

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function compact(value) {
  return text(value).replace(/\s+/g, ' ');
}

export function normalizeStatus(raw) {
  const value = text(raw).toLowerCase().replace(/[\s-]+/g, '_');
  if (!value) return 'new';
  if (value === 'followup') return 'follow_up';
  return STATUS_SET.has(value) ? value : null;
}

export function normalizePriority(raw) {
  const value = text(raw).toLowerCase();
  if (!value) return 'Medium';
  return PRIORITIES.get(value) ?? null;
}

function centreKey(name, district) {
  return `${compact(name).toLowerCase()}\u0000${compact(district).toLowerCase()}`;
}

function validateUrl(raw) {
  const value = text(raw);
  if (!value) return { ok: true, value: '' };
  if (value.length > 500) return { ok: false, error: 'url is longer than 500 characters.' };
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'url must start with http:// or https://.' };
    }
  } catch {
    return { ok: false, error: 'url is not a valid address.' };
  }
  return { ok: true, value };
}

// The header is required; an unknown extra column is reported (so a typo like
// "distric" is visible) but does not stop the import of the known columns.
export function parseCentreCsv(source) {
  const records = parseCsv(source);
  if (!records.length) return { ok: false, errors: ['The CSV file is empty.'], rows: [], unknownColumns: [] };

  const header = records[0].fields.map((field) => text(field).toLowerCase());
  if (header.every((field) => !field)) {
    return { ok: false, errors: ['The CSV header row is empty.'], rows: [], unknownColumns: [] };
  }

  const indexes = new Map();
  for (let index = 0; index < header.length; index += 1) {
    const name = header[index];
    if (!name) continue;
    if (indexes.has(name)) {
      return { ok: false, errors: [`The CSV has more than one "${name}" column.`], rows: [], unknownColumns: [] };
    }
    indexes.set(name, index);
  }

  const missing = ['name', 'district'].filter((column) => !indexes.has(column));
  if (missing.length) {
    return {
      ok: false,
      errors: [`Missing required column(s): ${missing.join(', ')}.`],
      rows: [],
      unknownColumns: [],
    };
  }

  const unknownColumns = [...indexes.keys()].filter((column) => !CENTRE_COLUMNS.includes(column));
  const rows = [];
  for (const record of records.slice(1)) {
    if (record.fields.every((field) => !text(field))) continue;
    const cell = (column) => {
      const index = indexes.get(column);
      return index === undefined ? '' : text(record.fields[index]);
    };
    rows.push({
      line: record.line,
      name: cell('name'),
      district: cell('district'),
      phone: cell('phone'),
      url: cell('url'),
      status: cell('status'),
      priority: cell('priority'),
    });
  }

  return { ok: true, errors: [], rows, unknownColumns };
}

export function validateCentreRow(row) {
  const reasons = [];
  const name = compact(row.name);
  const district = compact(row.district);
  const phone = text(row.phone);
  const status = normalizeStatus(row.status);
  const priority = normalizePriority(row.priority);
  const url = validateUrl(row.url);

  if (!name) reasons.push('name is required.');
  else if (name.length > 160) reasons.push('name is longer than 160 characters.');
  if (!district) reasons.push('district is required.');
  else if (district.length > 100) reasons.push('district is longer than 100 characters.');
  if (phone && !/^\+?[0-9][0-9 ()-]{5,24}$/.test(phone)) reasons.push('phone looks invalid.');
  if (status === null) reasons.push(`status must be one of: ${CENTRE_STATUSES.join(', ')}.`);
  if (priority === null) reasons.push('priority must be High, Medium or Low.');
  if (!url.ok) reasons.push(url.error);

  return {
    ok: reasons.length === 0,
    reasons,
    value: { name, district, phone, url: url.value, status, priority },
  };
}

// `existing` may be rows ({ name, district }) or keys from centreKey(). The
// first accepted occurrence wins; a later duplicate is rejected and points at
// the line that already carried it.
export function buildCentrePlan({ rows, existing = [], tenantId, makeId = randomUUID }) {
  const existingKeys = new Set(
    existing.map((row) => (typeof row === 'string' ? row : centreKey(row.name, row.district))),
  );
  const accepted = [];
  const rejected = [];
  const fileLines = new Map();

  for (const row of rows) {
    const check = validateCentreRow(row);
    if (!check.ok) {
      rejected.push({ line: row.line, reasons: check.reasons });
      continue;
    }

    const key = centreKey(check.value.name, check.value.district);
    if (fileLines.has(key)) {
      rejected.push({ line: row.line, reasons: [`Duplicate of line ${fileLines.get(key)} in this file.`] });
      continue;
    }
    if (existingKeys.has(key)) {
      rejected.push({ line: row.line, reasons: ['Already exists for this tenant.'] });
      continue;
    }

    fileLines.set(key, row.line);
    accepted.push({
      line: row.line,
      row: {
        id: makeId(),
        tenant_id: tenantId,
        name: check.value.name,
        district: check.value.district,
        phone: check.value.phone,
        url: check.value.url,
        status: check.value.status,
        priority: check.value.priority,
      },
    });
  }

  return { accepted, rejected };
}

export async function importCentres({ tenantSlug, rows, gateway, dryRun = false, makeId = randomUUID }) {
  const tenant = await gateway.findTenant(tenantSlug);
  if (!tenant) return { ok: false, error: `No tenant with slug "${tenantSlug}".` };
  if (tenant.status && tenant.status !== 'active') {
    return { ok: false, error: `Tenant "${tenantSlug}" is ${tenant.status}; activate it before importing centres.` };
  }

  const existing = await gateway.centreIdentities(tenant.id);
  const plan = buildCentrePlan({ rows, existing, tenantId: tenant.id, makeId });

  if (!dryRun && plan.accepted.length) {
    await gateway.insertCentres(plan.accepted.map((entry) => entry.row));
  }

  return {
    ok: true,
    tenant,
    plan,
    inserted: dryRun ? 0 : plan.accepted.length,
    dryRun,
  };
}
