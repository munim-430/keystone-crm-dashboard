// A deliberately small flag parser for the operator scripts. It rejects an
// unknown or repeated option instead of silently ignoring a typo, which is how
// an operator ends up onboarding the wrong tenant.
export function parseArgs(argv, { flags = [], values = [] } = {}) {
  const booleanFlags = new Set(flags);
  const valueFlags = new Set(values);
  const out = { flags: new Set(), values: new Map() };

  for (let index = 0; index < argv.length; index += 1) {
    const token = String(argv[index] ?? '');
    if (!token.startsWith('--') || token === '--') {
      throw new Error(`Unexpected argument: ${token || '(empty)'}`);
    }

    const equals = token.indexOf('=');
    const name = equals === -1 ? token.slice(2) : token.slice(2, equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);

    if (booleanFlags.has(name)) {
      if (inline !== undefined) throw new Error(`--${name} does not take a value.`);
      if (out.flags.has(name)) throw new Error(`--${name} was given twice.`);
      out.flags.add(name);
      continue;
    }

    if (valueFlags.has(name)) {
      if (out.values.has(name)) throw new Error(`--${name} was given twice.`);
      const value = inline !== undefined ? inline : argv[index + 1];
      if (typeof value !== 'string' || value === '' || value.startsWith('--')) {
        throw new Error(`--${name} needs a value.`);
      }
      if (inline === undefined) index += 1;
      out.values.set(name, value);
      continue;
    }

    throw new Error(`Unknown option: --${name}`);
  }

  return out;
}

export function requireValues(parsed, names) {
  const missing = names.filter((name) => !parsed.values.has(name));
  if (missing.length) {
    throw new Error(`Missing required option(s): ${missing.map((name) => `--${name}`).join(', ')}`);
  }
}
