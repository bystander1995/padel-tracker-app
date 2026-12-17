import { IS_BETA } from '../flavour';
import { useState } from 'react';
import { useApp } from './AppContext';
import { ChartIcon, BackIcon, FlameIcon, GearIcon, GridIcon, PlusIcon, ShareIcon } from './components/Icons';
import { MatchForm } from './components/MatchForm';
import { Toasts } from './components/Toasts';
import { UpdatePrompt } from './components/UpdatePrompt';
import { Calories } from './screens/Calories';
import { Dashboard } from './screens/Dashboard';
import { More } from './screens/More';
import { SettingsScreen } from './screens/SettingsScreen';
import { shareStats } from './share';

type Tab = 'dashboard' | 'more' | 'calories';
const TABS: { id: Tab; label: string; Icon: typeof ChartIcon }[] = [
  { id: 'dashboard', label: 'Dashboard', Icon: ChartIcon },
  { id: 'more', label: 'More', Icon: GridIcon },
  { id: 'calories', label: 'Calories', Icon: FlameIcon },
];

export function App() {
  const { ready, error, openReport, matches, profile, store, toast } = useApp();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [settings, setSettings] = useState(false);
  const [logging, setLogging] = useState(false);

  const share = async () => {
    try {
      const r = await shareStats(matches, profile?.weightKg ?? null, store.today());
      if (r === 'downloaded') toast('Stats card downloaded');
    } catch (e) {
      toast(`Couldn’t create the stats card: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  if (!ready) return <div className="app"><p className="empty">Loading…</p></div>;
  if (error) {
    return (
      <div className="app">
        <div className="card">
          <h2>Couldn’t open your data</h2>
          <p>{error}</p>
          <p className="small muted">Nothing has been changed or deleted. Try closing and reopening the app. If this keeps happening, your browser may be blocking storage (for example in private browsing).</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="app">
        <header className="topbar">
          {settings ? (
            <>
              <button className="icon-btn" aria-label="Back" onClick={() => setSettings(false)}><BackIcon /></button>
              <h1>Settings</h1>
            </>
          ) : (
            <>
              <h1>Court Log{IS_BETA && <span className="beta-badge">BETA</span>}<small>{IS_BETA ? 'Video analysis beta' : 'Padel Performance'}</small></h1>
              {tab === 'dashboard' && matches.length > 0 && (
                <button className="icon-btn" aria-label="Share stats card" onClick={() => void share()}><ShareIcon /></button>
              )}
              <button className="icon-btn" aria-label="Settings" onClick={() => setSettings(true)}><GearIcon /></button>
            </>
          )}
        </header>

        {openReport?.newerDataVersion && (
          <div className="banner"><p>Your data was saved by a newer version of the app. Reload to update before making changes.</p></div>
        )}
        {openReport?.migratedFrom !== null && openReport?.migratedFrom !== undefined && (
          <div className="banner info"><p>Your data was updated to the latest format. A snapshot of the original was kept.</p></div>
        )}

        <main>
          {settings ? <SettingsScreen /> : tab === 'dashboard' ? <Dashboard /> : tab === 'more' ? <More /> : <Calories />}
        </main>
      </div>

      {!settings && (
        <button className="fab" onClick={() => setLogging(true)}><PlusIcon />Log match</button>
      )}
      <nav className="tabs" aria-label="Main">
        <div className="tabs-inner" role="tablist">
          {TABS.map(({ id, label, Icon }) => (
            <button key={id} role="tab" className="tab" aria-selected={!settings && tab === id} onClick={() => { setTab(id); setSettings(false); window.scrollTo({ top: 0 }); }}>
              <Icon /><span>{label}</span>
            </button>
          ))}
        </div>
      </nav>
      {logging && <MatchForm onClose={() => setLogging(false)} />}
      <Toasts />
      <UpdatePrompt />
    </>
  );
}
