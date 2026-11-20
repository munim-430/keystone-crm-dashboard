import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

// The overlay is a classic browser script, not a module. Run it in a minimal
// fake document so the fresh-role decision (including the revocation paths)
// has a regression harness without a browser or jsdom.
const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'keystone-shell.js'), 'utf8');

function element(tag = 'div') {
  return {
    tagName: tag,
    className: '',
    innerHTML: '',
    textContent: '',
    href: '',
    rel: '',
    style: { cssText: '', setProperty() {}, removeProperty() {} },
    childNodes: [],
    appendChild(child) { this.childNodes.push(child); return child; },
    addEventListener() {},
    removeEventListener() {},
    getAttribute() { return null; },
    setAttribute() {},
    hasAttribute() { return false; },
  };
}

function runOverlay({ response, requiredRoles = '', pathname = '/pages/production/settings.html', fetchImpl } = {}) {
  const body = element('body');
  body.getAttribute = (name) => (name === 'data-keystone-roles' ? requiredRoles : null);
  const document = {
    readyState: 'complete',
    title: '',
    body,
    head: element('head'),
    documentElement: element('html'),
    createElement: (tag) => element(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => undefined,
  };
  const location = { pathname, replace: vi.fn() };
  const window = {};
  const fetchStub = fetchImpl ?? vi.fn(async () => response);
  // eslint-disable-next-line no-new-func
  const run = new Function('window', 'document', 'fetch', 'location', 'localStorage', 'setTimeout', source);
  run(window, document, fetchStub, location, { getItem: () => null, setItem: () => undefined }, setTimeout);
  return { window, location, fetchStub };
}

async function settle(overlay) {
  await overlay.window.KeystoneTenant.ready;
  await Promise.resolve();
  return overlay;
}

describe('the page overlay fails closed', () => {
  it('blocks when the config call is rejected (403 after a revoked membership)', async () => {
    const overlay = await settle(runOverlay({
      response: { ok: false, status: 403, json: async () => ({}) },
      requiredRoles: 'owner',
    }));
    expect(overlay.window.KeystoneTenant.blocked()).toBe(true);
    expect(overlay.location.replace).toHaveBeenCalledWith('/');
  });

  it('blocks when the config answers the signed-out public shape', async () => {
    const overlay = await settle(runOverlay({
      response: {
        ok: true,
        json: async () => ({ mode: 'public', tenant: { slug: 'n', name: 'N' }, branding: { brandName: 'N' }, title: 'N' }),
      },
      requiredRoles: 'owner',
    }));
    expect(overlay.window.KeystoneTenant.blocked()).toBe(true);
    expect(overlay.location.replace).toHaveBeenCalledWith('/');
  });

  it('blocks when the config call fails at the network level', async () => {
    const overlay = await settle(runOverlay({
      fetchImpl: vi.fn(() => Promise.reject(new Error('offline'))),
      requiredRoles: 'owner',
    }));
    expect(overlay.window.KeystoneTenant.blocked()).toBe(true);
    expect(overlay.location.replace).toHaveBeenCalledWith('/');
  });

  it('blocks a member whose fresh role lost the page', async () => {
    const overlay = await settle(runOverlay({
      response: {
        ok: true,
        json: async () => ({ mode: 'member', tenant: { slug: 'n', name: 'N' }, branding: { brandName: 'N' }, title: 'N', role: 'caller', hub: 'CALLER_1' }),
      },
      requiredRoles: 'owner',
    }));
    expect(overlay.window.KeystoneTenant.blocked()).toBe(true);
    expect(overlay.location.replace).toHaveBeenCalledWith('/');
  });
});

describe('the page overlay still admits valid sessions', () => {
  it('admits the legacy deployment owner', async () => {
    const overlay = await settle(runOverlay({
      response: {
        ok: true,
        json: async () => ({ mode: 'legacy', tenant: { slug: 'n', name: 'N' }, branding: { brandName: 'N' }, title: 'N', role: null, hub: null }),
      },
      requiredRoles: 'owner',
    }));
    expect(overlay.window.KeystoneTenant.blocked()).toBe(false);
    expect(overlay.location.replace).not.toHaveBeenCalled();
  });

  it('admits an owner to an owner page and a caller to a generic page', async () => {
    const owner = await settle(runOverlay({
      response: {
        ok: true,
        json: async () => ({ mode: 'member', tenant: { slug: 'n', name: 'N' }, branding: { brandName: 'N' }, title: 'N', role: 'owner', hub: 'ALL' }),
      },
      requiredRoles: 'owner',
    }));
    expect(owner.window.KeystoneTenant.blocked()).toBe(false);
    expect(owner.location.replace).not.toHaveBeenCalled();

    const caller = await settle(runOverlay({
      response: {
        ok: true,
        json: async () => ({ mode: 'member', tenant: { slug: 'n', name: 'N' }, branding: { brandName: 'N' }, title: 'N', role: 'caller', hub: 'CALLER_1' }),
      },
      requiredRoles: 'owner admin caller viewer',
    }));
    expect(caller.window.KeystoneTenant.blocked()).toBe(false);
    expect(caller.location.replace).not.toHaveBeenCalled();
  });
});
