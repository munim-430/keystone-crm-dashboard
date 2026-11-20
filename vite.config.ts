import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';

type Handler = (req: IncomingMessage, res: ServerResponse) => unknown;

// Runs the Vercel functions in ./api during `vite dev` and `vite preview`,
// so the login works locally exactly as it does once deployed.
function localApi(mode: string): Plugin {
  const routes = ['login', 'session', 'session/page', 'logout', 'admin/invite', 'tenant/config', 'health'];
  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    const name = (req.url || '').split('?')[0].replace(/^\/api\//, '');
    if (!(req.url || '').startsWith('/api/') || !routes.includes(name)) return next();
    Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
    try {
      const file = pathToFileURL(path.resolve(process.cwd(), 'api', `${name}.js`)).href;
      const mod = (await import(/* @vite-ignore */ file)) as { default: Handler };
      await mod.default(req, res);
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: String(error) }));
    }
  };
  return {
    name: 'keystone-local-api',
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), localApi(mode)],
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) return 'vendor-echarts';
          if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    // The browser suite belongs to Playwright, not Vitest. Without this,
    // `npm test` would try to run e2e/smoke.spec.ts as a unit test.
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
  },
}));
