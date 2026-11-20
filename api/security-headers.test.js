import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

function headerMap(source) {
  const block = config.headers.find((entry) => entry.source === source);
  expect(block, `headers block for ${source}`).toBeTruthy();
  return Object.fromEntries(block.headers.map((header) => [header.key, header.value]));
}

function directives(csp) {
  return Object.fromEntries(
    csp
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...values] = part.split(/\s+/);
        return [name, values];
      }),
  );
}

const headers = headerMap('/(.*)');
const csp = directives(headers['Content-Security-Policy']);

describe('production security headers', () => {
  it('serves the browser isolation headers', () => {
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('same-origin');
    expect(headers['X-Robots-Tag']).toBe('noindex, nofollow');
  });

  it('asks for HTTPS for one year, including subdomains', () => {
    expect(headers['Strict-Transport-Security']).toMatch(/^max-age=31536000/);
    expect(headers['Strict-Transport-Security']).toContain('includeSubDomains');
  });

  it('turns off camera, microphone, location and payment', () => {
    const policy = headers['Permissions-Policy'];
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment']) {
      expect(policy).toContain(`${feature}=()`);
    }
  });

  it('locks the document down while keeping the vendored pages working', () => {
    expect(csp['default-src']).toEqual(["'self'"]);
    expect(csp['object-src']).toEqual(["'none'"]);
    expect(csp['frame-ancestors']).toEqual(["'none'"]);
    expect(csp['base-uri']).toEqual(["'self'"]);
    expect(csp['form-action']).toEqual(["'self'"]);

    // Transitional: the 58 vendored Gentelella pages carry inline theme and
    // guard scripts and inline layout styles. Removing 'unsafe-inline' is a
    // follow-up, not a permanent decision; see docs/runbooks/staging.md.
    expect(csp['script-src']).toContain("'self'");
    expect(csp['script-src']).toContain("'unsafe-inline'");
    expect(csp['style-src']).toContain("'self'");
    expect(csp['style-src']).toContain("'unsafe-inline'");
    expect(csp['script-src']).not.toContain("'unsafe-eval'");
    expect(csp['style-src']).toContain('https://unpkg.com');
  });

  it('allows the Supabase connection and local/blob images only', () => {
    expect(csp['connect-src']).toContain("'self'");
    expect(csp['connect-src']).toContain('https://*.supabase.co');
    expect(csp['connect-src']).toContain('wss://*.supabase.co');
    expect(csp['img-src']).toContain("'self'");
    expect(csp['img-src']).toContain('data:');
    expect(csp['img-src']).toContain('blob:');
    expect(csp['font-src']).toContain("'self'");
  });
});
