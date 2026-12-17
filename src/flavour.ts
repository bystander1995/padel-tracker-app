/**
 * Which build of the app this is. The normal app uses the real IndexedDB database.
 * The video-analysis beta (`npm run beta`, mode "beta", see .env.beta) uses its own
 * database, so it can never read or write the real match data.
 */
export const REAL_DB_NAME = 'padel-performance';

export interface Flavour {
  isBeta: boolean;
  dbName: string;
}

export function resolveFlavour(env: { VITE_APP_FLAVOUR?: string; VITE_DB_NAME?: string }): Flavour {
  const isBeta = env.VITE_APP_FLAVOUR === 'beta';
  const dbName = env.VITE_DB_NAME?.trim() || (isBeta ? '' : REAL_DB_NAME);
  if (isBeta && (dbName === '' || dbName === REAL_DB_NAME)) {
    // Fail closed: a beta build must name a separate database.
    throw new Error('Beta build must set VITE_DB_NAME to a database other than the real one.');
  }
  return { isBeta, dbName };
}

export const FLAVOUR = resolveFlavour(import.meta.env);
export const IS_BETA = FLAVOUR.isBeta;
export const DB_NAME = FLAVOUR.dbName;
