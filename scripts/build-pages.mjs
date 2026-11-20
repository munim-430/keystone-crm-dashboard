// Builds Gentelella v4's 58 pages into public/pages, then applies the Keystone
// overlay: auth guard, branding, sidebar links and the placeholder-data badge.
//
// Gentelella is vendored unmodified under vendor/gentelella (MIT); this script
// is the only place its output is altered.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';
import { PAGE_REQUIREMENTS, rolesForPage } from '../shared/roles.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(root, 'vendor/gentelella');
const built = path.join(vendor, 'dist');
const out = path.join(root, 'public/pages');

// The 58-page overlay talks to Supabase directly, so the project is injected at
// build time. There is deliberately no fallback project: a deployment that
// omits the URL must fail here rather than read another tenant's rows.
function supabaseConfig() {
  const env = { ...loadEnv('production', root, ''), ...process.env };
  const url = (env.VITE_SUPABASE_URL || '').trim();
  const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

  if (!url) {
    throw new Error(
      '[pages] VITE_SUPABASE_URL is required. Set it in .env.local or the deployment environment; the 58-page overlay has no fallback project.',
    );
  }
  if (!key) {
    throw new Error(
      '[pages] VITE_SUPABASE_PUBLISHABLE_KEY is required. Set it in .env.local or the deployment environment.',
    );
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('unsupported protocol');
  } catch {
    throw new Error(`[pages] VITE_SUPABASE_URL is not a valid http(s) URL: ${url}`);
  }
  return { url, key };
}

const supabase = supabaseConfig();

// Pages whose content is template data rather than live Keystone data. Each one
// shows the "Placeholder data" badge until it is wired to the database.
const PLACEHOLDER_PAGES = new Set([
  'calendar', 'chat', 'contacts', 'e_commerce', 'file_manager', 'inbox', 'invoice',
  'kanban', 'media_gallery', 'notifications', 'order_detail', 'orders',
  'other_charts', 'product_detail', 'projects', 'project_detail', 'settings',
  'tables', 'tables_dynamic', 'theme', 'user_management', 'widgets',
  'chartjs', 'echarts', 'index', 'index2', 'index3', 'index4', 'profile', 'playground', 'pricing_tables',
]);

// The two document templates stay templates: their tables hold sample rows.
// Each gets a visible link to the live React workspace, which does the same job
// against the tenant's private storage bucket. Do not rebuild them here.
const DOCUMENT_TEMPLATES = {
  file_manager: {
    view: 'files',
    text: 'Gentelella file-manager template — its table is sample data. Live documents, uploads and downloads are in the Documents workspace.',
  },
  media_gallery: {
    view: 'media',
    text: 'Gentelella media-gallery template — its tiles are sample data. The tenant’s own images are in the Documents workspace.',
  },
};

function run() {
  console.log('[pages] building Gentelella v4…');
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'],
    { cwd: vendor, env: { ...process.env, BASE_PATH: '/pages/', NODE_ENV: 'production' }, stdio: 'inherit' },
  );
  if (result.status !== 0) throw new Error(`Gentelella build failed with code ${result.status}`);
}

// A real front door for /pages: every admin page, grouped, behind the guard.
// Without it the template's own index redirects to the CRM dashboard, which
// makes the 58 pages look missing.
const PAGES = [
  ['CRM', [
    ['index2', 'Coverage dashboard'], ['index3', 'Pipeline dashboard'], ['index4', 'Data feeds dashboard'],
    ['contacts', 'Users'], ['user_management', 'User management'], ['profile', 'Profile'], ['settings', 'Settings'],
    ['tables', 'Centers — static'], ['tables_dynamic', 'Centers — searchable'],
    ['map', 'District coverage'], ['calendar', 'Calendar'], ['notifications', 'Alerts'], ['widgets', 'Widgets'],
  ]],
  ['Candidates & fees', [
    ['e_commerce', 'Services'], ['product_detail', 'Service detail'], ['orders', 'Candidate files'],
    ['order_detail', 'File detail'], ['invoice', 'Fee invoice'], ['pricing_tables', 'Fee schedule'],
  ]],
  ['Outreach', [['chat', 'Conversations'], ['inbox', 'Message log']]],
  ['Recruitment', [['kanban', 'Recruitment board'], ['projects', 'Employers'], ['project_detail', 'Employer detail']]],
  ['Documents', [['file_manager', 'Files'], ['media_gallery', 'Media']]],
  ['Charts', [['chartjs', 'Districts & carriers'], ['echarts', 'Status & notes'], ['other_charts', 'Priority & assignment']]],
  ['Forms & UI', [
    ['form', 'General form'], ['form_advanced', 'Advanced controls'], ['form_buttons', 'Buttons'], ['form_upload', 'Upload'],
    ['form_validation', 'Validation'], ['form_wizards', 'Wizard'], ['general_elements', 'UI elements'], ['icons', 'Icons'],
    ['playground', 'Playground'], ['theme', 'Theme generator'], ['typography', 'Typography'],
  ]],
  ['Layouts', [['fixed_footer', 'Fixed footer'], ['fixed_sidebar', 'Fixed sidebar'], ['level2', 'Nested page'], ['plain_page', 'Blank page']]],
  ['System', [
    ['faq', 'Help center'], ['landing', 'Landing page'], ['coming_soon', 'Coming soon'], ['maintenance', 'Maintenance'],
    ['offline', 'Offline'], ['lock_screen', 'Lock screen'], ['login', 'Sign in (template)'], ['register', 'Sign up (template)'],
    ['forgot_password', 'Forgot password (template)'], ['verify_2fa', 'Two-factor (template)'],
    ['page_403', '403'], ['page_404', '404'], ['page_500', '500'],
  ]],
];

const LIVE_STEMS = new Set([
  'contacts', 'user_management', 'profile', 'settings', 'tables', 'tables_dynamic',
  'notifications', 'calendar', 'widgets', 'index2', 'index3', 'index4',
  'chartjs', 'echarts', 'other_charts', 'map',
]);

async function writeDirectoryPage() {
  const { renderShell } = await import(pathToFileURL(path.join(vendor, 'src/v4/shell-render.js')).href);
  const assets = readdirSync(path.join(out, 'assets'));
  const css = assets.find((f) => /^main-v4-.*\.css$/.test(f)) || assets.find((f) => f.endsWith('.css'));
  const js = readdirSync(path.join(out, 'js')).find((f) => /^main-v4-.*\.js$/.test(f));
  const shell = renderShell({ activeKey: 'pages', breadcrumb: ['Home', 'Admin pages'] });
  const groups = PAGES.map(([group, items]) => {
    const links = items.map(([stem, label]) => {
      const badge = LIVE_STEMS.has(stem)
        ? '<span class="dir-live">Live</span>'
        : PLACEHOLDER_PAGES.has(stem)
          ? '<span class="dir-badge">Placeholder data</span>'
          : '<span class="dir-static">Static</span>';
      // The page-session roles come from the shared map so the directory and
      // the middleware cannot disagree about who may open a page.
      const roles = rolesForPage(stem).join(' ');
      return `<a class="dir-link" href="/pages/production/${stem}.html" data-roles="${roles}"><span>${label}</span>${badge}</a>`;
    }).join('');
    return `<section class="dir-group"><h2>${group}</h2><div class="dir-grid">${links}</div></section>`;
  }).join('');
  const html = `<!DOCTYPE html>
<html lang="en" data-sw="off">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow">
<title>Admin pages | CRM</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/pages/assets/${css}">
<link rel="stylesheet" href="/pages/keystone-pages.css">
<script>(function(){try{var t=localStorage.getItem('theme');var d=window.matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.setAttribute('data-theme',t||(d?'dark':'light'));}catch(e){}})();</script>
<script src="/pages/keystone-guard.js"></script>
<style>
  :root {
    --body-bg: #f5f7fb; --bg-surface: #fff; --border-color: #e6e7eb; --text: #1e2633;
    --text-muted: #7e8896; --primary: #1ABB9C; --primary-lt: rgba(26,187,156,.06);
    --yellow-lt: rgba(245,159,0,.06); --green: #2fb344; --green-lt: rgba(47,179,68,.06);
    --font: 'Inter', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  }
  [data-theme='dark'] {
    --body-bg: #0f1623; --bg-surface: #1a2332; --border-color: rgba(255,255,255,.08);
    --text: #e6ebf2; --text-muted: #8a93a3; --yellow-lt: rgba(245,159,0,.16); --green-lt: rgba(47,179,68,.16);
  }
  .dir-wrap { max-width: 1080px; margin: 0 auto; padding: 24px; }
  .dir-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 28px; }
  .dir-brand { display: flex; align-items: center; gap: 10px; font-size: 17px; font-weight: 700; color: var(--text); }
  .dir-brand img { width: 34px; height: 34px; object-fit: contain; background: #fff; border-radius: 7px; padding: 2px; }
  .dir-brand [data-tenant-mark]:empty { display: none; }
  .dir-brand [data-tenant-mark] { display: inline-flex; align-items: center; }
  .dir-brand span { font-size: 15px; font-weight: 600; }
  .dir-brand b { font-weight: 700; letter-spacing: .2px; }
  .dir-brand-suffix { color: var(--text-muted); font-weight: 500 !important; }
  .dir-head a { color: var(--primary); font-weight: 600; font-size: 13px; }
  .dir-lede { color: var(--text-muted); font-size: 13px; margin: -12px 0 28px; }
  .dir-group { margin-bottom: 26px; }
  .dir-group h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .4px; color: var(--text-muted); margin: 0 0 10px; }
  .dir-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; }
  .dir-link { display: flex; align-items: center; justify-content: space-between; gap: 8px; background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px; color: var(--text); text-decoration: none; font-size: 13px; }
  .dir-link:hover { border-color: var(--primary); text-decoration: none; }
  .dir-static { font-size: 9.5px; font-weight: 600; color: var(--text-muted); background: var(--body-bg); border-radius: 999px; padding: 2px 6px; }
  .dir-badge { font-size: 9.5px; font-weight: 600; color: #b45309; background: var(--yellow-lt); border: 1px solid rgba(245,159,0,0.35); border-radius: 999px; padding: 2px 6px; white-space: nowrap; }
  .dir-live { font-size: 9.5px; font-weight: 600; color: var(--green); background: var(--green-lt); border-radius: 999px; padding: 2px 6px; }
</style>
</head>
<body data-shell="admin" data-page="directory" data-breadcrumb="Home > Admin pages" data-keystone-roles="${rolesForPage('').join(' ')}">
${shell.sidebar}
${shell.topbar}
<main id="main-content" tabindex="-1" class="main">
<div class="page-wrapper">
<div class="dir-wrap">
  <div class="dir-head">
    <div class="dir-brand"><span data-tenant-mark></span><span data-tenant-name>CRM</span><span class="dir-brand-suffix">— admin pages</span></div>
    <a href="/">← Back to the dashboard</a>
  </div>
  <p class="dir-lede">All 58 Gentelella pages: the ${PAGES.reduce((n, [, items]) => n + items.length, 0)} below plus the CRM dashboard. <strong>Live</strong> pages read tenant records; <strong>Placeholder data</strong> pages read seeded <code>ks_*</code> rows that you can delete; <strong>Static</strong> pages hold no data.</p>
  ${groups}
</div>
</div>
${shell.footer}
</main>
<script type="module" src="/pages/js/${js}"></script>
<script src="/pages/keystone-shell.js"></script>
<script src="/pages/keystone-data.js"></script>
</body>
</html>`;
  writeFileSync(path.join(out, 'index.html'), html);
}

function postProcess() {
  const pagesDir = path.join(out, 'production');
  if (!existsSync(pagesDir)) throw new Error('Gentelella build produced no production/ directory');
  let count = 0;
  for (const file of readdirSync(pagesDir)) {
    if (!file.endsWith('.html')) continue;
    const stem = file.replace(/\.html$/, '');
    const full = path.join(pagesDir, file);
    let html = readFileSync(full, 'utf8');

    // No service worker: these pages are behind a login and must never serve a
    // cached copy of the shell after a deploy.
    html = html.replace(/<html\b/i, '<html data-sw="off"');
    // The tenant's favicon replaces this at runtime; the empty data URI keeps
    // the template's own icon out of the tab in the meantime.
    html = html.replace(/<link rel="icon"[^>]*>/i, '<link rel="icon" href="data:,">');
    // Fonts are bundled; drop the template's Google Fonts requests.
    html = html.replace(/<link rel="preconnect"[^>]*>\s*/gi, '');
    html = html.replace(/<link[^>]+fonts\.googleapis\.com[^>]*>\s*/gi, '');
    // Auth guard + overlay styles before anything paints.
    html = html.replace(
      /<\/head>/i,
      '<link rel="stylesheet" href="/pages/keystone-pages.css">\n<script src="/pages/keystone-guard.js"></script>\n</head>',
    );
    // Branding, sidebar links, live data and the placeholder badge.
    html = html.replace(/<\/body>/i, '<script src="/pages/keystone-shell.js" defer></script>\n<script src="/pages/keystone-data.js" defer></script>\n</body>');
    const admin = /data-shell=["']admin["']/.test(html);
    const livePage = /data-page=["'](users|user_management|profile|tables|tables-dynamic|notifications|calendar|widgets|dashboard-2|dashboard-3|dashboard-4|charts|echarts|other-charts|map|settings)["']/.test(html);
    const placeholder = !admin || (PLACEHOLDER_PAGES.has(stem) && !livePage);
    const attrs = [
      admin ? '' : 'data-keystone-standalone="1"',
      placeholder ? 'data-keystone-placeholder="1"' : '',
      livePage ? 'data-keystone-live="1"' : '',
      // The fresh role check in keystone-shell.js reads this list; a stale
      // cookie can open the shell but not keep a page its role has lost.
      `data-keystone-roles="${rolesForPage(stem).join(' ')}"`,
    ].filter(Boolean).join(' ');
    if (attrs) html = html.replace(/<body\b/i, `<body ${attrs}`);
    // Restricted links in the template's own sidebar get the same role
    // annotation the directory uses, so keystone-shell.js can hide them without
    // a second copy of the route map.
    html = html.replace(/<a\b([^>]*?)href="([A-Za-z0-9_-]+)\.html"([^>]*)>/gi, (match, before, stem, after) => {
      if (!Object.prototype.hasOwnProperty.call(PAGE_REQUIREMENTS, stem)) return match;
      if (`${before}${after}`.includes('data-roles=')) return match;
      return `<a${before}href="${stem}.html"${after} data-roles="${rolesForPage(stem).join(' ')}">`;
    });
    // Ticket 13: the file-manager and media-gallery templates stay as they are,
    // with a visible way through to the live /documents workspace.
    const template = DOCUMENT_TEMPLATES[stem];
    if (template) {
      const label = template.view === 'media' ? 'Media' : 'Files';
      html = html.replace(
        /<div class="page-wrapper">/i,
        `<div class="page-wrapper">\n<div class="ks-template-link" role="note"><span>${template.text}</span><a href="/documents?view=${template.view}">Open Documents → ${label}</a></div>`,
      );
    }
    writeFileSync(full, html);
    count += 1;
  }
  console.log(`[pages] ${count} pages built and patched into public/pages`);
}

rmSync(out, { recursive: true, force: true });
run();
mkdirSync(out, { recursive: true });
cpSync(built, out, { recursive: true });
rmSync(path.join(out, 'stats.html'), { force: true });
await writeDirectoryPage();

// Overlay files and self-hosted fonts (Gentelella's pages otherwise fetch Inter
// from Google Fonts). The Supabase project is deployment configuration, so both
// placeholders are filled from the environment, never from a literal in source.
const overlay = path.join(root, 'scripts/pages-overlay');
for (const file of readdirSync(overlay)) {
  // Tests live beside the overlay for a readable harness; they are not part of
  // the shipped bundle.
  if (/\.test\.[cm]?js$/.test(file)) continue;
  let source = readFileSync(path.join(overlay, file), 'utf8');
  if (file.endsWith('.js')) {
    source = source
      .replaceAll('__SUPABASE_URL__', supabase.url)
      .replaceAll('__SUPABASE_KEY__', supabase.key);
  }
  writeFileSync(path.join(out, file), source);
}
const fonts = path.join(out, 'fonts');
mkdirSync(fonts, { recursive: true });
const fontFiles = [
  ['node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter-latin.woff2'],
  ['node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff2', 'noto-bengali-400.woff2'],
  ['node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-600-normal.woff2', 'noto-bengali-600.woff2'],
];
for (const [from, to] of fontFiles) cpSync(path.join(root, from), path.join(fonts, to));
postProcess();
