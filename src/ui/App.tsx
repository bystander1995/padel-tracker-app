import { useCallback, useEffect, useState } from 'react';
import type { Match } from '../domain/types';
import { boot } from '../data/boot';
import type { PersistStatus } from '../data/storage';
import { CaloriesTab } from './CaloriesTab';
import { ToastProvider, useToast } from './components';
import { Dashboard } from './Dashboard';
import { db, useMatches, useProfile } from './hooks';
import { LogMatchSheet } from './LogMatchSheet';
import { MoreTab } from './MoreTab';
import { Settings } from './Settings';
import { shareStats } from './shareCard';
import { UpdatePrompt } from './UpdatePrompt';

type Tab = 'dashboard' | 'more' | 'calories';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '◉' },
  { id: 'more', label: 'More', icon: '▤' },
  { id: 'calories', label: 'Calories', icon: '🔥' },
];

function Shell() {
  const toast = useToast();
  const matches = useMatches();
  const profile = useProfile();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [settings, setSettings] = useState(false);
  const [logging, setLogging] = useState<{ editing?: Match } | null>(null);
  const [persist, setPersist] = useState<PersistStatus | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    boot(db())
      .then((r) => {
        setPersist(r.persist);
        if (r.migratedFrom !== null) toast({ text: `Data upgraded from v${r.migratedFrom} (snapshot saved)` });
      })
      .catch((e: Error) => setBootError(e.message));
  }, [toast]);

  const onShare = useCallback(async () => {
    if (!matches) return;
    try {
      const r = await shareStats(matches, profile.weightKg);
      if (r === 'downloaded') toast({ text: 'Stats card downloaded' });
    } catch (e) {
      toast({ text: `Couldn't create image: ${(e as Error).message}` });
    }
  }, [matches, profile.weightKg, toast]);

  const closeLog = useCallback(() => setLogging(null), []);

  if (bootError) {
    return (
      <main className="app">
        <div className="card" style={{ marginTop: 24 }}>
          <h2>Storage problem</h2>
          <p>The app couldn't open its database: {bootError}</p>
          <p className="small muted">Your data has not been changed. Try reloading. If you're in private browsing, storage may be unavailable.</p>
        </div>
      </main>
    );
  }

  return (
    <>
      <header className="topbar app" style={{ paddingBottom: 10 }}>
        <div className="brand">
          Court <span>Log</span>
        </div>
        {!settings && (
          <button className="icon-btn" aria-label="Settings" onClick={() => setSettings(true)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
        )}
      </header>
      <main className="app" style={{ paddingTop: 0 }}>
        {!matches ? (
          <p className="muted" role="status">Loading…</p>
        ) : settings ? (
          <Settings persist={persist} onPersist={setPersist} onClose={() => setSettings(false)} />
        ) : tab === 'dashboard' ? (
          <Dashboard matches={matches} onLog={() => setLogging({})} onEdit={(m) => setLogging({ editing: m })} onShare={() => void onShare()} />
        ) : tab === 'more' ? (
          <MoreTab matches={matches} />
        ) : (
          <CaloriesTab matches={matches} />
        )}
      </main>
      {!settings && (
        <button className="fab" onClick={() => setLogging({})} aria-label="Log match">
          <span aria-hidden="true" style={{ fontSize: '1.5rem', lineHeight: 1 }}>+</span> Log match
        </button>
      )}
      <nav className="tabs" aria-label="Sections">
        <div className="tabs-inner" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              className="tab"
              aria-selected={!settings && tab === t.id}
              onClick={() => {
                setSettings(false);
                setTab(t.id);
                window.scrollTo(0, 0);
              }}
            >
              <span aria-hidden="true">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      {logging && <LogMatchSheet editing={logging.editing} onClose={closeLog} />}
      <UpdatePrompt />
    </>
  );
}

export function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
