// Vercel Routing Middleware: the server check in front of the 58 static admin
// pages. It runs before the page HTML is served, so a signed-out visitor never
// receives a page shell, and a role that may not open a surface receives a 403
// before any data call.
//
// This is a fast denial, not the authority. Every config and data call re-reads
// the membership (api/tenant/config.js), so a stale cookie can open at most a
// generic shell whose first config call returns the current role.
//
// Written against the Web Fetch API only: no node:crypto, no Buffer, no Next
// imports. The local `vite dev` server does not run this file, so the client
// guard in scripts/pages-overlay/keystone-guard.js remains as defence in depth.
import { canOpenPage } from './shared/roles.js';
import {
  hasValidLegacySession,
  pageTenantId,
  verifyPageCookie,
} from './shared/page-session.js';

export const config = {
  matcher: ['/pages/:path*'],
};

// Static assets contain no tenant records and cannot be mistaken for a page.
// Letting them through keeps an unauthenticated directory page from losing its
// stylesheet, while every .html request still passes the guard below.
const PUBLIC_ASSET = /^\/pages\/(?:js|assets|images|fonts)\//;
const PUBLIC_FILE = /^\/pages\/[A-Za-z0-9._-]+\.(?:css|js|map|txt|webmanifest|ico|png|svg|woff2?)$/;

function isPublicAsset(pathname) {
  return PUBLIC_ASSET.test(pathname) || PUBLIC_FILE.test(pathname);
}

// Resolve the page pathname to the shape the route map understands. A static
// file server decodes percent escapes, so the guard must do the same before it
// decides; otherwise /pages/production/%73ettings.html would look generic and
// a caller would receive the owner-only HTML. Malformed encoding, a path that
// still hides an escape after decoding, or a path that escapes /pages is
// denied rather than guessed.
function pagePath(url) {
  const raw = new URL(url).pathname;
  let decoded = raw;
  for (let round = 0; round < 3; round += 1) {
    let next;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return null;
    }
    if (next === decoded) break;
    decoded = next;
  }
  if (/%[0-9a-f]{2}/i.test(decoded)) return null;

  let normalized;
  try {
    normalized = new URL(decoded, 'https://page.local').pathname;
  } catch {
    return null;
  }
  if (normalized !== '/pages' && !normalized.startsWith('/pages/')) return null;
  return normalized;
}

// The continuation protocol used by Vercel middleware (the same response that
// @vercel/functions' next() returns). Keeping it here avoids a dependency for
// one header.
function allow() {
  return new Response(null, { headers: { 'x-middleware-next': '1' } });
}

function forbid(message) {
  return new Response(message, {
    status: 403,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

function redirectHome(request) {
  const url = new URL(request.url);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  return new Response(null, {
    status: 307,
    headers: {
      location: url.toString(),
      'cache-control': 'no-store',
    },
  });
}

export default async function middleware(request) {
  const pathname = pagePath(request.url);
  if (!pathname) return forbid('Malformed page address.');
  if (isPublicAsset(pathname)) return allow();

  const cookieHeader = request.headers.get('cookie') || '';
  const page = await verifyPageCookie(cookieHeader);

  if (page) {
    const pinnedTenant = pageTenantId();
    if (pinnedTenant && page.tenantId !== pinnedTenant) {
      return forbid('This page belongs to another tenant.');
    }
    if (!canOpenPage(page.role, pathname)) {
      return forbid('Your role does not include this page.');
    }
    return allow();
  }

  // Transition: a valid shared-password session is the deployment owner. The
  // page cookie replaces this path once account mode is the default.
  if (await hasValidLegacySession(cookieHeader)) {
    if (!canOpenPage('owner', pathname)) {
      return forbid('Your role does not include this page.');
    }
    return allow();
  }

  return redirectHome(request);
}
