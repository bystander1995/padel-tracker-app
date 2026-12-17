import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PadelDB } from '../data/db';
import { DB_NAME } from '../flavour';
import { requestPersistence } from '../data/persist';
import { Store, type OpenReport } from '../data/store';
import type { Match, MonthlyGoal, Profile, Settings } from '../domain/types';

export interface AppState {
  ready: boolean;
  error: string | null;
  openReport: OpenReport | null;
  matches: Match[]; // active only
  goals: MonthlyGoal[];
  profile: Profile | null;
  settings: Settings | null;
  lastBackupAt: string | null;
}

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void | Promise<void> };
}

interface Ctx extends AppState {
  store: Store;
  reload: () => Promise<void>;
  toast: (text: string, action?: Toast['action']) => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  /** Run a store action, reload, and report errors as a toast. */
  run: <T>(fn: (s: Store) => Promise<T>) => Promise<T | undefined>;
}

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children, store: injected }: { children: ReactNode; store?: Store }) {
  const store = useMemo(() => injected ?? new Store(new PadelDB(DB_NAME)), [injected]);
  const [state, setState] = useState<AppState>({
    ready: false, error: null, openReport: null, matches: [], goals: [], profile: null, settings: null, lastBackupAt: null,
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const reload = useCallback(async () => {
    const [matches, goals, profile, settings, lastBackupAt] = await Promise.all([
      store.activeMatches(), store.getGoals(), store.getProfile(), store.getSettings(), store.getLastBackupAt(),
    ]);
    setState((s) => ({ ...s, ready: true, matches, goals, profile, settings, lastBackupAt }));
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const openReport = await store.open();
        if (cancelled) return;
        setState((s) => ({ ...s, openReport }));
        if (!(await store.getMeta('persistRequested'))) {
          await requestPersistence();
          await store.setMeta('persistRequested', true);
        }
        await reload();
      } catch (e) {
        setState((s) => ({ ...s, ready: true, error: e instanceof Error ? e.message : String(e) }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, reload]);

  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const toast = useCallback(
    (text: string, action?: Toast['action']) => {
      const id = nextId.current++;
      setToasts((ts) => [...ts.slice(-2), { id, text, action }]);
      setTimeout(() => dismissToast(id), action ? 7000 : 3500);
    },
    [dismissToast],
  );

  const run = useCallback(
    async <T,>(fn: (s: Store) => Promise<T>) => {
      try {
        const out = await fn(store);
        await reload();
        return out;
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e));
        return undefined;
      }
    },
    [store, reload, toast],
  );

  const value: Ctx = { ...state, store, reload, toast, toasts, dismissToast, run };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside AppProvider');
  return c;
}
