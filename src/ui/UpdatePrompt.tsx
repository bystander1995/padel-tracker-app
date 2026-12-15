import { useRegisterSW } from 'virtual:pwa-register/react';

/** Shows a banner when a new version of the app is ready. Data is unaffected by updates. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div className="toast" role="status">
      <span>New version available</span>
      <button onClick={() => void updateServiceWorker(true)}>Update</button>
      <button style={{ background: 'transparent' }} onClick={() => setNeedRefresh(false)} aria-label="Dismiss">✕</button>
    </div>
  );
}
