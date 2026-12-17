import { useState } from 'react';
import { formatUk } from '../../domain/dates';
import { useApp } from '../AppContext';
import { downloadText } from '../download';
import { AnalysisView } from './AnalysisView';
import { useAnalyses, videoStore } from './useVideo';

/** Beta only: import analysis.json files from Google Drive and attach them to matches. */
export function VideoSection() {
  const { matches, toast } = useApp();
  const { list, reload } = useAnalyses();
  const [pending, setPending] = useState<{ text: string; name: string } | null>(null);
  const [matchId, setMatchId] = useState<string>('');
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...matches].sort((a, b) => b.date.localeCompare(a.date));
  const label = (id: string | null) => {
    const m = matches.find((x) => x.id === id);
    return m ? `${formatUk(m.date)}${m.partner ? ` with ${m.partner}` : ''}` : 'Not attached to a match';
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setPending({ text: await f.text(), name: f.name });
    setMatchId(sorted[0]?.id ?? '');
  };

  const doImport = async () => {
    if (!pending) return;
    try {
      const a = await videoStore().importAnalysis(pending.text, matchId || null, pending.name);
      setPending(null);
      await reload();
      setOpen(a.id);
      toast('Video analysis imported');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  const backup = async () => {
    const b = await videoStore().exportBackup();
    downloadText(`court-log-video-BETA-video-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b, null, 2), 'application/json');
  };

  return (
    <section className="card" aria-labelledby="va-h">
      <h2 id="va-h">Video analyses</h2>
      <p className="small muted">Import the <span className="mono">analysis.json</span> from Google Drive → CourtLog → results → (video name). Video data is kept apart from your match data.</p>
      <label className="btn block">
        Import analysis.json
        <input type="file" accept="application/json,.json" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {pending && (
        <div style={{ marginTop: 12 }}>
          <label className="small">Attach to match
            <select value={matchId} onChange={(e) => setMatchId(e.target.value)} style={{ width: '100%', minHeight: 44 }}>
              <option value="">No match yet</option>
              {sorted.map((m) => <option key={m.id} value={m.id}>{label(m.id)}</option>)}
            </select>
          </label>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <button className="btn primary" onClick={() => void doImport()}>Import</button>
            <button className="btn ghost" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}
      {list.length === 0 ? <p className="empty">No video analyses yet.</p> : list.map((a) => (
        <button key={a.id} className="list-item" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => setOpen(a.id)}>
          <div className="grow">
            <div><strong>{label(a.matchId)}</strong></div>
            <div className="small muted">{a.data.video.fileName} · {a.data.rallies.length} points</div>
          </div>
          <span aria-hidden>›</span>
        </button>
      ))}
      {list.length > 0 && <button className="btn small ghost" onClick={() => void backup()}>Back up video analyses</button>}
      {open && <AnalysisView id={open} onClose={() => { setOpen(null); void reload(); }} matchLabel={label} />}
    </section>
  );
}
