// Pure onboarding rules: arguments, settings, hub territory, the write plan and
// the orchestration. The Supabase gateway is injected so the rules and the
// dry-run promise can be tested without a project. Nothing here knows a tenant
// id, a project ref or a service key.
import { randomUUID } from 'node:crypto';
import { legacyProfileRole } from '../../api/_invite.js';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const CURRENCY_PATTERN = /^[A-Z]{3}$/;
export const HUB_PATTERN = /^CALLER_[A-Z0-9_]+$/;

export const NEUTRAL_PRIMARY_COLOR = '#2D6CDF';
export const NEUTRAL_CURRENCY = 'BDT';
export const DEFAULT_PIPELINE = Object.freeze({
  name: 'Recruitment',
  employer: '',
  country: '',
  quota: 0,
  status: 'open',
  is_placeholder: false,
});

const SETTINGS_KEYS = new Set([
  'brandName',
  'legalName',
  'logo',
  'mark',
  'favicon',
  'primaryColor',
  'corridors',
  'stage1Fee',
  'stage2Fee',
  'currency',
  'contact',
]);
const CONTACT_KEYS = ['phone', 'email', 'address'];

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function compact(value) {
  return text(value).replace(/\s+/g, ' ');
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function safeAsset(value, label, errors) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') {
    errors.push(`${label} must be a path or URL string.`);
    return null;
  }
  const cleaned = value.trim();
  if (!cleaned) return null;
  if (cleaned.length > 500) errors.push(`${label} is longer than 500 characters.`);
  else if (!/^\/(?!\/)/.test(cleaned) && !/^https:\/\//i.test(cleaned)) {
    errors.push(`${label} must start with "/" or "https://".`);
  } else if (/\s/.test(cleaned)) {
    errors.push(`${label} must not contain whitespace.`);
  }
  return cleaned;
}

function fee(value, label, errors) {
  if (value == null || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000_000) {
    errors.push(`${label} must be a number between 0 and 1,000,000,000.`);
    return null;
  }
  return Math.round(number * 100) / 100;
}

// The neutral shape every tenant can start from. A settings file only needs to
// name what differs; the rest stays null or empty rather than inheriting
// another customer's brand, corridors or fees.
export function neutralSettings(name) {
  return {
    brandName: name,
    legalName: name,
    logo: null,
    mark: null,
    favicon: null,
    primaryColor: NEUTRAL_PRIMARY_COLOR,
    corridors: [],
    stage1Fee: null,
    stage2Fee: null,
    currency: NEUTRAL_CURRENCY,
    contact: {},
  };
}

export function validateSettings(raw, { name } = {}) {
  const errors = [];
  if (raw != null && !isPlainObject(raw)) {
    return { ok: false, errors: ['Settings must be a JSON object.'], value: neutralSettings(compact(name)) };
  }
  const input = raw ?? {};

  for (const key of Object.keys(input)) {
    if (!SETTINGS_KEYS.has(key)) errors.push(`Unknown settings key: ${key}.`);
  }

  const brandName = compact(input.brandName) || compact(name) || '';
  const legalName = compact(input.legalName) || brandName;
  if (brandName.length < 1 || brandName.length > 80) errors.push('brandName must be between 1 and 80 characters.');
  if (legalName.length < 1 || legalName.length > 120) errors.push('legalName must be between 1 and 120 characters.');

  const primaryColor = text(input.primaryColor) || NEUTRAL_PRIMARY_COLOR;
  if (!COLOR_PATTERN.test(primaryColor)) errors.push('primaryColor must be a six-digit hex colour, for example #2D6CDF.');

  const corridors = [];
  if (input.corridors != null) {
    if (!Array.isArray(input.corridors)) {
      errors.push('corridors must be an array of names.');
    } else {
      for (const entry of input.corridors) {
        if (typeof entry !== 'string') {
          errors.push('Every corridor must be a string.');
          continue;
        }
        const value = compact(entry);
        if (!value || value.length > 60) {
          errors.push('A corridor name must be between 1 and 60 characters.');
        } else if (corridors.includes(value)) {
          errors.push(`Duplicate corridor: ${value}.`);
        } else {
          corridors.push(value);
        }
      }
      if (corridors.length > 30) errors.push('No more than 30 corridors.');
    }
  }

  const stage1Fee = fee(input.stage1Fee, 'stage1Fee', errors);
  const stage2Fee = fee(input.stage2Fee, 'stage2Fee', errors);

  const currency = (text(input.currency) || NEUTRAL_CURRENCY).toUpperCase();
  if (!CURRENCY_PATTERN.test(currency)) errors.push('currency must be a three-letter code, for example BDT.');

  // Evaluate the asset rules before `ok` is computed; a bad logo is an error.
  const logo = safeAsset(input.logo, 'logo', errors);
  const mark = safeAsset(input.mark, 'mark', errors);
  const favicon = safeAsset(input.favicon, 'favicon', errors);

  const contact = {};
  if (input.contact != null) {
    if (!isPlainObject(input.contact)) {
      errors.push('contact must be an object with phone, email or address.');
    } else {
      for (const key of Object.keys(input.contact)) {
        if (!CONTACT_KEYS.includes(key)) errors.push(`Unknown contact key: ${key}.`);
      }
      const phone = compact(input.contact.phone);
      if (phone) {
        if (!/^\+?[0-9 ()-]{6,24}$/.test(phone)) errors.push('contact.phone looks invalid.');
        else contact.phone = phone;
      }
      const email = text(input.contact.email).toLowerCase();
      if (email) {
        if (!EMAIL_PATTERN.test(email)) errors.push('contact.email looks invalid.');
        else contact.email = email;
      }
      const address = compact(input.contact.address);
      if (address) {
        if (address.length > 200) errors.push('contact.address is longer than 200 characters.');
        else contact.address = address;
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      brandName,
      legalName,
      logo,
      mark,
      favicon,
      primaryColor,
      corridors,
      stage1Fee,
      stage2Fee,
      currency,
      contact,
    },
  };
}

// Two accepted shapes:
//   { "CALLER_1": ["Cumilla", "Feni"], "CALLER_2": ["Rajshahi"] }
//   [{ "hub": "CALLER_1", "district": "Cumilla" }]
// A duplicate pair is an error, not a silent de-duplication: it usually means
// the same district was listed twice in a hand-edited file.
export function validateHubs(raw) {
  const errors = [];
  const pairs = [];
  const seen = new Set();

  const add = (hubValue, districtValue) => {
    const hub = text(hubValue).toUpperCase();
    const district = compact(districtValue);
    if (!HUB_PATTERN.test(hub)) {
      errors.push(`Hub must look like CALLER_1, got "${hubValue}".`);
      return;
    }
    if (!district || district.length > 100) {
      errors.push(`A district for ${hub} must be between 1 and 100 characters.`);
      return;
    }
    const key = `${hub}\u0000${district.toLowerCase()}`;
    if (seen.has(key)) {
      errors.push(`Duplicate hub territory: ${hub} / ${district}.`);
      return;
    }
    seen.add(key);
    pairs.push({ hub, district });
  };

  if (raw != null) {
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (!isPlainObject(entry)) {
          errors.push('Each hub entry must be an object with hub and district.');
          continue;
        }
        add(entry.hub, entry.district);
      }
    } else if (isPlainObject(raw)) {
      for (const [hub, districts] of Object.entries(raw)) {
        if (!Array.isArray(districts)) {
          errors.push(`The districts for ${hub} must be an array.`);
          continue;
        }
        for (const district of districts) add(hub, district);
      }
    } else {
      errors.push('Hubs must be a JSON array or object.');
    }
  }

  return { ok: errors.length === 0, errors, value: pairs };
}

export function validateOnboarding({ slug, name, ownerEmail, ownerName, settings, hubs } = {}) {
  const errors = [];

  const cleanSlug = text(slug);
  if (!cleanSlug) errors.push('--slug is required.');
  else if (cleanSlug.length < 3 || cleanSlug.length > 40) errors.push('--slug must be between 3 and 40 characters.');
  else if (!SLUG_PATTERN.test(cleanSlug)) errors.push('--slug must be lowercase letters, digits and single hyphens.');

  const cleanName = compact(name);
  if (cleanName.length < 2 || cleanName.length > 100) errors.push('--name must be between 2 and 100 characters.');

  const cleanEmail = text(ownerEmail).toLowerCase();
  if (!EMAIL_PATTERN.test(cleanEmail)) errors.push('--owner-email must be a valid email address.');

  const cleanOwnerName = compact(ownerName);
  if (cleanOwnerName.length < 2 || cleanOwnerName.length > 80) errors.push('--owner-name must be between 2 and 80 characters.');

  const settingsCheck = validateSettings(settings, { name: cleanName });
  errors.push(...settingsCheck.errors);
  const hubsCheck = validateHubs(hubs);
  errors.push(...hubsCheck.errors);

  return {
    ok: errors.length === 0,
    errors,
    value: {
      slug: cleanSlug,
      name: cleanName,
      ownerEmail: cleanEmail,
      ownerName: cleanOwnerName,
      settings: settingsCheck.value,
      hubs: hubsCheck.value,
    },
  };
}

export function onboardingPlan(value, {
  tenantId = randomUUID(),
  ownerUserId = randomUUID(),
  pipelineId = randomUUID(),
  now = new Date(),
} = {}) {
  const invitedAt = (now instanceof Date ? now : new Date(now)).toISOString();

  return {
    tenant: {
      id: tenantId,
      slug: value.slug,
      name: value.name,
      status: 'active',
      settings: value.settings,
    },
    owner: {
      id: ownerUserId,
      auth_user_id: ownerUserId,
      email: value.ownerEmail,
      pin: null,
      name: value.ownerName,
      // The dashboard's legacy profile column, kept in step with the owner
      // membership below. The membership is the authority.
      role: legacyProfileRole('owner'),
      hub: 'ALL',
      phone: null,
      is_active: true,
      invited_at: invitedAt,
      tenant_id: tenantId,
    },
    membership: {
      tenant_id: tenantId,
      user_id: ownerUserId,
      role: 'owner',
      status: 'invited',
    },
    hubs: value.hubs.map((row) => ({ tenant_id: tenantId, hub: row.hub, district: row.district })),
    pipeline: {
      id: pipelineId,
      tenant_id: tenantId,
      ...DEFAULT_PIPELINE,
    },
  };
}

export function describePlan(plan) {
  const fees = [plan.tenant.settings.stage1Fee, plan.tenant.settings.stage2Fee]
    .map((value) => (value == null ? '—' : `${value} ${plan.tenant.settings.currency}`))
    .join(' / ');
  return [
    `insert tenants: "${plan.tenant.name}" (${plan.tenant.slug}) id ${plan.tenant.id}`,
    `settings: brand "${plan.tenant.settings.brandName}", ${plan.tenant.settings.corridors.length} corridor(s), stage 1 / stage 2 ${fees}`,
    `invite owner ${plan.owner.email}, profile ${plan.owner.id}, membership owner/invited`,
    `insert hub_districts: ${plan.hubs.length} row(s)`,
    `insert ks_pipelines: "${plan.pipeline.name}" (${plan.pipeline.id}), is_placeholder false`,
  ];
}

// Orchestration. The gateway owns every Supabase call:
//   findTenant(slug), createTenant(row), createOwnerProfile(row),
//   createMembership(row), createHubRows(rows), createPipeline(row),
//   inviteOwner({ email }), updateTenantSettings(id, settings),
//   cleanup({ tenantId, userId })
export async function onboardTenant(value, gateway, { dryRun = Boolean(value.dryRun) } = {}) {
  const existing = await gateway.findTenant(value.slug);

  if (existing) {
    if (!value.updateSettings) {
      return {
        ok: false,
        error: `Tenant "${value.slug}" already exists (${existing.id}). Nothing was changed. Re-run with --update-settings to replace only its settings.`,
      };
    }
    const writes = [`update tenants.settings where id = ${existing.id} (${existing.slug})`];
    if (dryRun) return { ok: true, dryRun: true, action: 'update-settings', tenantId: existing.id, writes };
    await gateway.updateTenantSettings(existing.id, value.settings);
    return { ok: true, dryRun: false, action: 'update-settings', tenantId: existing.id, writes };
  }

  if (dryRun) {
    const plan = onboardingPlan(value, {
      tenantId: '<new tenant id>',
      ownerUserId: '<new owner profile id>',
      pipelineId: '<new pipeline id>',
    });
    return { ok: true, dryRun: true, action: 'create', plan, writes: describePlan(plan) };
  }

  // The invite comes first: it is the only step that can fail because the email
  // already has an Auth account, and no tenant row exists yet to clean up.
  const invite = await gateway.inviteOwner({ email: value.ownerEmail });
  let plan = null;

  try {
    plan = onboardingPlan(value, { ownerUserId: invite.userId });
    await gateway.createTenant(plan.tenant);
    await gateway.createOwnerProfile(plan.owner);
    await gateway.createMembership(plan.membership);
    if (plan.hubs.length) await gateway.createHubRows(plan.hubs);
    await gateway.createPipeline(plan.pipeline);
  } catch (error) {
    try {
      await gateway.cleanup({ tenantId: plan?.tenant.id ?? null, userId: invite.userId });
    } catch {
      // Best effort: the original error is the one the operator needs to see.
    }
    throw error;
  }

  return {
    ok: true,
    dryRun: false,
    action: 'create',
    plan,
    actionLink: invite.actionLink ?? null,
    // No SMTP is assumed. The owner forwards the one-time link; that is the
    // same contract as POST /api/admin/invite.
    emailSent: false,
  };
}
