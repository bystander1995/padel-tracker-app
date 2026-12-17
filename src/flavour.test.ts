import { readFileSync } from 'node:fs';
import { REAL_DB_NAME, resolveFlavour } from './flavour';

describe('app flavour / database isolation', () => {
  it('normal build uses the real database', () => {
    expect(resolveFlavour({})).toEqual({ isBeta: false, dbName: REAL_DB_NAME });
  });

  it('beta build refuses the real database or a missing name', () => {
    expect(() => resolveFlavour({ VITE_APP_FLAVOUR: 'beta' })).toThrow();
    expect(() => resolveFlavour({ VITE_APP_FLAVOUR: 'beta', VITE_DB_NAME: REAL_DB_NAME })).toThrow();
  });

  it('.env.beta selects a separate database', () => {
    const env = Object.fromEntries(
      readFileSync('.env.beta', 'utf8').split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => l.split('=', 2)),
    );
    const f = resolveFlavour(env);
    expect(f.isBeta).toBe(true);
    expect(f.dbName).not.toBe(REAL_DB_NAME);
  });
});
