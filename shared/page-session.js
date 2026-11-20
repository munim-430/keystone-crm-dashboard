// The short-lived page session the 58 static admin pages are guarded by.
//
// Payload: { sub, tenant_id, role, iat, exp } — base64url JSON.
// Signature: HMAC-SHA256 over the base64url payload, keyed by
// PAGE_SESSION_SECRET. The cookie is HttpOnly, Secure, SameSite=Lax, Path=/.
//
// Written with Web Crypto only (no node:crypto, no Buffer) so the same code
// runs in the Vercel middleware and in a serverless Node function.
import { isRole } from './roles.js';

export const PAGE_COOKIE = 'ks_page';
export const LEGACY_COOKIE = 'ks_session';
export const PAGE_SESSION_TTL_SECONDS = 10 * 60;

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

let cachedSecret = null;
let cachedKey = null;
let cachedLegacyMaterial = null;
let cachedLegacyKey = null;

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function pageSecret() {
  return text(process.env.PAGE_SESSION_SECRET);
}

function legacyPassword() {
  return process.env.DASHBOARD_PASSWORD || '';
}

function pageTenant() {
  return text(process.env.PAGE_TENANT_ID);
}

function encodeBase64Url(bytes) {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    out += BASE64URL[first >> 2];
    out += BASE64URL[((first & 0x03) << 4) | ((second ?? 0) >> 4)];
    if (second === undefined) break;
    out += BASE64URL[((second & 0x0f) << 2) | ((third ?? 0) >> 6)];
    if (third === undefined) break;
    out += BASE64URL[third & 0x3f];
  }
  return out;
}

function decodeBase64Url(value) {
  if (typeof value !== 'string' || value.length % 4 === 1) return null;
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const char of value) {
    const digit = BASE64URL.indexOf(char);
    if (digit === -1) return null;
    buffer = ((buffer << 6) | digit) & 0x3fff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

async function hmacKey(secret) {
  if (cachedSecret === secret && cachedKey) return cachedKey;
  cachedKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  cachedSecret = secret;
  return cachedKey;
}

async function legacyKey(password, sessionSecret) {
  const material = `${sessionSecret}:${password}:ks-dashboard-v1`;
  if (cachedLegacyMaterial === material && cachedLegacyKey) return cachedLegacyKey;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(material));
  cachedLegacyKey = await globalThis.crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  cachedLegacyMaterial = material;
  return cachedLegacyKey;
}

export function pageSessionConfigured() {
  return pageSecret().length > 0;
}

// The tenant this deployment pins for its pages, if any. Unset means the
// deployment accepts every tenant it can resolve; no tenant id is assumed.
export function pageTenantId() {
  return pageTenant();
}

export function cookieValue(cookieHeader, name) {
  if (typeof cookieHeader !== 'string' || !cookieHeader) return '';
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length);
  }
  return '';
}

export function pageSessionCookie(value, { maxAge = PAGE_SESSION_TTL_SECONDS } = {}) {
  return `${PAGE_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearedPageCookie() {
  return `${PAGE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function signPageSession({ sub, tenantId, role, ttlSeconds = PAGE_SESSION_TTL_SECONDS, now = Date.now() } = {}) {
  const secret = pageSecret();
  if (!secret) throw new Error('PAGE_SESSION_SECRET is not set.');
  const subject = text(sub);
  const tenant = text(tenantId);
  if (!subject || !tenant) throw new Error('A page session needs a subject and a tenant.');
  if (!isRole(role)) throw new Error('A page session needs a known role.');

  const issuedAt = Math.floor(now / 1000);
  const lifetime = Math.max(1, Math.floor(Number(ttlSeconds) || PAGE_SESSION_TTL_SECONDS));
  const payload = JSON.stringify({
    sub: subject,
    tenant_id: tenant,
    role,
    iat: issuedAt,
    exp: issuedAt + lifetime,
  });
  const payloadPart = encodeBase64Url(encoder.encode(payload));
  const signature = await globalThis.crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(payloadPart));
  return `${payloadPart}.${encodeBase64Url(new Uint8Array(signature))}`;
}

// Returns the verified payload, or null for anything forged, tampered,
// malformed or expired. The caller must still re-read the membership: the
// role in the payload is a routing hint, never the authority.
export async function verifyPageSession(value, { now = Date.now() } = {}) {
  const secret = pageSecret();
  if (!secret || typeof value !== 'string' || !value) return null;

  const parts = value.split('.');
  if (parts.length !== 2) return null;
  const [payloadPart, signaturePart] = parts;
  if (!payloadPart || !signaturePart) return null;

  const signature = decodeBase64Url(signaturePart);
  if (!signature || signature.length !== 32) return null;
  const valid = await globalThis.crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    signature,
    encoder.encode(payloadPart),
  );
  if (!valid) return null;

  const payloadBytes = decodeBase64Url(payloadPart);
  if (!payloadBytes) return null;
  let payload;
  try {
    payload = JSON.parse(decoder.decode(payloadBytes));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;

  const subject = text(payload.sub);
  const tenant = text(payload.tenant_id);
  const expiresAt = Number(payload.exp);
  if (!subject || !tenant || !isRole(payload.role) || !Number.isFinite(expiresAt)) return null;
  if (expiresAt * 1000 <= now) return null;

  return {
    sub: subject,
    tenantId: tenant,
    role: payload.role,
    issuedAt: Number.isFinite(Number(payload.iat)) ? Number(payload.iat) * 1000 : null,
    expiresAt: expiresAt * 1000,
  };
}

export async function verifyPageCookie(cookieHeader, options) {
  return verifyPageSession(cookieValue(cookieHeader, PAGE_COOKIE), options);
}

// The Vercel middleware receives a web Request; the API routes receive an
// IncomingMessage. Accept either without importing a Node type.
export async function pageSessionFromRequest(req, options) {
  const headers = req?.headers;
  const cookieHeader = typeof headers?.get === 'function' ? headers.get('cookie') : headers?.cookie;
  return verifyPageCookie(cookieHeader || '', options);
}

// Edge-safe verification of the legacy shared-password cookie. It mirrors
// api/_auth.js exactly: HMAC-SHA256 over the expiry with a key derived from
// SESSION_SECRET + DASHBOARD_PASSWORD. Used only during the transition.
export async function hasValidLegacySession(cookieHeader) {
  const password = legacyPassword();
  if (!password) return false;
  const raw = cookieValue(cookieHeader, LEGACY_COOKIE);
  if (!raw) return false;
  const [expiry, mac] = raw.split('.');
  if (!expiry || !mac) return false;
  const expiresAt = Number(expiry);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;

  const signature = decodeBase64Url(mac);
  if (!signature || signature.length !== 32) return false;
  const key = await legacyKey(password, process.env.SESSION_SECRET || '');
  return globalThis.crypto.subtle.verify('HMAC', key, signature, encoder.encode(expiry));
}
