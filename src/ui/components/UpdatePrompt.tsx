import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/** Shows a notice when the app is ready offline or a new version is waiting. Updates never touch data. */
export function UpdatePrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], offlineReady: [offlineReady, setOfflineReady], updateServiceWorker } = useRegisterSW();
  useEffect(() => {
    if (!offlineReady) return;
    const t = setTimeout(() => setOfflineReady(false), 4000);
    return () => clearTimeout(t);
  }, [offlineReady, setOfflineReady]);
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="toasts" style={{ bottom: 'calc(var(--nav-h) + 150px + var(--safe-bottom))' }} role="status">
      <div className="toast">
        <span>{needRefresh ? 'A new version of the app is ready.' : 'Ready to work offline.'}</span>
        {needRefresh && <button onClick={() => void updateServiceWorker(true)}>Update</button>}
        <button onClick={() => { setNeedRefresh(false); setOfflineReady(false); }}>{needRefresh ? 'Later' : 'OK'}</button>
      </div>
    </div>
  );
}
