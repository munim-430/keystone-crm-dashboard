import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCTION_REF, root } from './harness.mjs';

function migrate(env) {
  const base = { ...process.env, SUPABASE_ACCESS_TOKEN: 'test-token', ...env };
  if (!('SUPABASE_PROJECT_REF' in env)) delete base.SUPABASE_PROJECT_REF;
  return spawnSync(process.execPath, [path.join(root, 'scripts/migrate.mjs')], {
    cwd: root,
    env: base,
    encoding: 'utf8',
    timeout: 10_000,
  });
}

describe('migration runner guard', () => {
  it('requires an explicit project ref', () => {
    const result = migrate({});
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('SUPABASE_PROJECT_REF is required');
  });

  it('refuses the production project without the explicit flag', () => {
    const result = migrate({ SUPABASE_PROJECT_REF: PRODUCTION_REF });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Refusing to apply migrations to production');
    expect(result.stderr).toContain('--allow-production');
  });
});
