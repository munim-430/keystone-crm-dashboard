// Builds Gentelella v4's 58 pages into public/pages, then applies the Keystone
// overlay: auth guard, branding, sidebar links and the placeholder-data badge.
//
// Gentelella is vendored unmodified under vendor/gentelella (MIT); this script
// is the only place its output is altered.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(root, 'vendor/gentelella');
const built = path.join(vendor, 'dist');
const out = path.join(root, 'public/pages');

// Pages whose content is template data rather than live Keystone data. Each one
// shows the "Placeholder data" badge until it is wired to the database.
const PLACEHOLDER_PAGES = new Set([
  'calendar', 'chat', 'contacts', 'e_commerce', 'file_manager', 'inbox', 'invoice',
  'kanban', 'media_gallery', 'notifications', 'order_detail', 'orders',
  'other_charts', 'product_detail', 'projects', 'project_detail', 'settings',
  'tables', 'tables_dynamic', 'theme', 'user_management', 'widgets',
  'chartjs', 'echarts', 'index', 'index2', 'index3', 'index4', 'profile', 'playground', 'pricing_tables',
]);

function run() {
  console.log('[pages] building Gentelella v4…');
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'],
    { cwd: vendor, env: { ...process.env, BASE_PATH: '/pages/', NODE_ENV: 'production' }, stdio: 'inherit' },
  );
  if (result.status !== 0) throw new Error(`Gentelella build failed with code ${result.status}`);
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
    ].filter(Boolean).join(' ');
    if (attrs) html = html.replace(/<body\b/i, `<body ${attrs}`);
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

// Keystone overlay files and self-hosted fonts (Gentelella's pages otherwise
// fetch Inter from Google Fonts).
const overlay = path.join(root, 'scripts/pages-overlay');
const supabaseKey = /sb_publishable_[A-Za-z0-9_-]+/.exec(readFileSync(path.join(root, 'src/lib/supabase.ts'), 'utf8'))[0];
for (const file of readdirSync(overlay)) {
  let source = readFileSync(path.join(overlay, file), 'utf8');
  if (file.endsWith('.js')) source = source.replace('__SUPABASE_KEY__', supabaseKey);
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
