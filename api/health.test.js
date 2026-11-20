import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import handler, { healthVersion } from './health.js';

const ENV_KEYS = ['VERCEL_GIT_COMMIT_SHA', 'APP_VERSION'];
const saved = {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  delete process.env.VERCEL_GIT_COMMIT_SHA;
  delete process.env.APP_VERSION;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

function fakeRes() {
  return {
    statusCode: 0,
    body: '',
    headers: {},
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = String(value);
    },
    end(chunk) {
      this.body = chunk ?? '';
    },
  };
}

describe('GET /api/health', () => {
  it('returns only ok and version', () => {
    process.env.APP_VERSION = '7.8.9';
    const res = fakeRes();
    handler({ method: 'GET', headers: {} }, res);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true, version: '7.8.9' });
    expect(Object.keys(JSON.parse(res.body)).sort()).toEqual(['ok', 'version']);
  });

  it('is not cached and carries no tenant data', () => {
    process.env.VERCEL_GIT_COMMIT_SHA = 'abcdef0123456789abcdef';
    const res = fakeRes();
    handler({ method: 'GET', headers: {} }, res);

    expect(res.headers['cache-control']).toBe('no-store, max-age=0');
    expect(res.headers['content-type']).toContain('application/json');
    const body = JSON.parse(res.body);
    expect(body.version).toBe('abcdef012345');
    expect(body).not.toHaveProperty('tenant');
    expect(body).not.toHaveProperty('slug');
    expect(body).not.toHaveProperty('settings');
  });

  it('answers a HEAD probe without a body', () => {
    const res = fakeRes();
    handler({ method: 'HEAD', headers: {} }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('');
  });

  it('refuses any other method', () => {
    const res = fakeRes();
    handler({ method: 'POST', headers: {} }, res);

    expect(res.statusCode).toBe(405);
    expect(JSON.parse(res.body)).toEqual({ ok: false, error: 'Method not allowed' });
  });
});

describe('healthVersion', () => {
  it('prefers the commit, then the app version, then dev', () => {
    expect(healthVersion({ VERCEL_GIT_COMMIT_SHA: '0123456789abcdef', APP_VERSION: '1.2.3' })).toBe('0123456789ab');
    expect(healthVersion({ APP_VERSION: '1.2.3' })).toBe('1.2.3');
    expect(healthVersion({})).toBe('dev');
  });
});
