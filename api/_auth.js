import crypto from 'node:crypto';

const COOKIE = 'ks_session';
const MAX_AGE_S = 60 * 60 * 12;

function password() {
  return process.env.DASHBOARD_PASSWORD || '';
}

function key() {
  return crypto
    .createHash('sha256')
    .update(`${process.env.SESSION_SECRET || ''}:${password()}:ks-dashboard-v1`)
    .digest();
}

function sign(payload) {
  return crypto.createHmac('sha256', key()).update(payload).digest('base64url');
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function isConfigured() {
  return password().length > 0;
}

export function checkPassword(candidate) {
  return isConfigured() && safeEqual(candidate, password());
}

export function hasValidSession(req) {
  if (!isConfigured()) return false;
  const raw = (req.headers.cookie || '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const [exp, mac] = raw.slice(COOKIE.length + 1).split('.');
  if (!exp || !mac || Number(exp) < Date.now()) return false;
  return safeEqual(mac, sign(exp));
}

function cookie(value, maxAge, req) {
  const proto = req.headers['x-forwarded-proto'] || '';
  const secure = proto.includes('https') ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function sessionCookie(req) {
  const exp = String(Date.now() + MAX_AGE_S * 1000);
  return cookie(`${exp}.${sign(exp)}`, MAX_AGE_S, req);
}

export function clearedCookie(req) {
  return cookie('', 0, req);
}

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  // A parsed body from the platform, or a request double without a stream:
  // there is nothing left to read.
  if (!req || typeof req[Symbol.asyncIterator] !== 'function') return {};
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) return {};
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}
