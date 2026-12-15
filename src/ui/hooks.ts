import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_META, DEFAULT_PROFILE, DEFAULT_SETTINGS, type Goal, type Match, type Meta, type Profile, type Settings } from '../domain/types';
import { getMeta, getProfile, getSettings } from '../data/dataset';
import { getDB } from '../data/db';

export const db = () => getDB();

/** All matches including soft-deleted (stats helpers filter them). */
export function useMatches(): Match[] | undefined {
  return useLiveQuery(() => db().matches.toArray(), []);
}

export function useProfile(): Profile {
  return useLiveQuery(() => getProfile(db()), []) ?? DEFAULT_PROFILE;
}

export function useSettings(): Settings {
  return useLiveQuery(() => getSettings(db()), []) ?? DEFAULT_SETTINGS;
}

export function useMeta(): Meta {
  return useLiveQuery(() => getMeta(db()), []) ?? DEFAULT_META;
}

export function useGoals(): Goal[] {
  return useLiveQuery(() => db().goals.toArray(), []) ?? [];
}
