import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPageSession, startPageSession } from './pageSession';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startPageSession', () => {
  it('posts the access token to the exchange endpoint', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await startPageSession('access-token')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/session/page');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer access-token');
  });

  it('reports a refusal without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403 })));
    expect(await startPageSession('access-token')).toBe(false);
  });

  it('does nothing without a token and survives a network failure', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await startPageSession('')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await startPageSession('access-token')).toBe(false);
  });
});

describe('clearPageSession', () => {
  it('deletes the cookie server-side and swallows failures', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await clearPageSession();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/session/page');
    expect(init.method).toBe('DELETE');
    expect(init.credentials).toBe('same-origin');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await expect(clearPageSession()).resolves.toBeUndefined();
  });
});
