import { describe, expect, it } from 'vitest';
import { parseArgs, requireValues } from './args.mjs';

describe('parseArgs', () => {
  it('reads value options and boolean flags in either form', () => {
    const parsed = parseArgs(
      ['--slug', 'acme', '--name=Acme Overseas', '--dry-run'],
      { values: ['slug', 'name'], flags: ['dry-run'] },
    );

    expect(parsed.values.get('slug')).toBe('acme');
    expect(parsed.values.get('name')).toBe('Acme Overseas');
    expect(parsed.flags.has('dry-run')).toBe(true);
  });

  it('rejects an unknown option instead of ignoring a typo', () => {
    expect(() => parseArgs(['--slgu', 'acme'], { values: ['slug'] })).toThrow(/Unknown option: --slgu/);
  });

  it('rejects a missing value, a repeated option and a value on a flag', () => {
    expect(() => parseArgs(['--slug'], { values: ['slug'] })).toThrow(/needs a value/);
    expect(() => parseArgs(['--slug', 'a', '--slug', 'b'], { values: ['slug'] })).toThrow(/twice/);
    expect(() => parseArgs(['--dry-run=yes'], { flags: ['dry-run'] })).toThrow(/does not take a value/);
  });

  it('requires every named value', () => {
    const parsed = parseArgs(['--slug', 'acme'], { values: ['slug', 'name'] });
    expect(() => requireValues(parsed, ['slug', 'name'])).toThrow(/--name/);
  });
});
