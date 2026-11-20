import { describe, expect, it } from 'vitest';
import handler from './logout.js';

function request(headers = {}) {
  return { method: 'POST', url: '/api/logout', headers };
}

function response() {
  return {
    statusCode: 0,
    body: '',
    headers: {},
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    end(chunk) {
      this.body = chunk ?? '';
    },
  };
}

describe('POST /api/logout', () => {
  it('clears both the shared-password session and the page cookie', () => {
    const res = response();
    handler(request({ 'x-forwarded-proto': 'https' }), res);

    expect(res.statusCode).toBe(200);
    const cookies = res.headers['set-cookie'];
    expect(Array.isArray(cookies)).toBe(true);
    expect(cookies).toHaveLength(2);

    const [legacy, page] = cookies;
    expect(legacy).toContain('ks_session=;');
    expect(legacy).toContain('Max-Age=0');
    expect(legacy).toContain('Secure');
    expect(page).toContain('ks_page=;');
    expect(page).toContain('Max-Age=0');
    expect(page).toContain('HttpOnly');
    expect(page).toContain('Secure');
    expect(page).toContain('SameSite=Lax');
  });

  it('still clears both over plain http in local development', () => {
    const res = response();
    handler(request(), res);
    const cookies = res.headers['set-cookie'];
    expect(cookies[0]).toContain('ks_session=;');
    expect(cookies[1]).toContain('ks_page=;');
  });
});
