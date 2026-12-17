import { useState } from 'react';
import type { PlayerStatsJson } from '../../video/analysis';
import { tagSummary } from '../../video/videoStore';
import { useApp } from '../AppContext';
import { Stat } from '../components/bits';
import { Sheet } from '../components/Sheet';
import { Heatmap } from './Heatmap';
import { playerNames, SHOT_LABEL } from './names';
import { Playback } from './Playback';
import { saveAppData } from './saveAppData';
import { useAnalysis, videoStore } from './useVideo';

export function AnalysisView({ id, onClose, matchLabel }: { id: string; onClose: () => void; matchLabel: (id: string | null) => string }) {
  const { matches, toast } = useApp();
  const { a, tags, reload } = useAnalysis(id);
  const [scope, setScope] = useState<'all' | 'rallies'>('rallies');
  const [picking, setPicking] = useState<'me' | 'partner' | null>(null);
  const [playing, setPlaying] = useState(false);
  if (!a) return <Sheet title="Video analysis" onClose={onClose}><p className="empty">Loading…</p></Sheet>;
  const names = playerNames(a);
  const hasRallies = a.data.players.some((p) => p.ralliesOnly);
  const view = (pid: number | null) => {
    const p = a.data.players.find((x) => x.id === pid);
    if (!p) return null;
    return scope === 'rallies' && p.ralliesOnly ? { ...p.ralliesOnly, shots: p.shots } : { stats: p.stats, heatmap: p.heatmap, shots: p.shots };
  };
  const me = view(a.meId), partner = view(a.partnerId);
  const ts = tagSummary(tags);

  const choose = async (pid: number) => {
    const mode = picking ?? (!a.meId ? 'me' : null);
    try {
      if (mode === 'me') await videoStore().setPlayers(a.id, pid, a.partnerId === pid ? null : a.partnerId);
      if (mode === 'partner') await videoStore().setPlayers(a.id, a.meId, pid);
      setPicking(mode === 'me' ? 'partner' : null);
      await reload();
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };

  if (playing) return <Playback analysis={a} tags={tags} onTagged={reload} onClose={() => setPlaying(false)} />;

  return (
    <Sheet title="Video analysis" onClose={onClose}>
      <p className="small muted">{matchLabel(a.matchId)} · {a.data.video.fileName}</p>
      <label className="small">Match
        <select value={a.matchId ?? ''} style={{ width: '100%', minHeight: 44 }}
          onChange={async (e) => { await videoStore().attachToMatch(a.id, e.target.value || null); await reload(); }}>
          <option value="">No match</option>
          {[...matches].sort((x, y) => y.date.localeCompare(x.date)).map((m) => <option key={m.id} value={m.id}>{matchLabel(m.id)}</option>)}
        </select>
      </label>

      <h3>Who's who</h3>
      {(!a.meId || picking) && <p className="small"><strong>{picking === 'partner' ? 'Now tap your partner.' : 'Tap the player who is you.'}</strong></p>}
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
        {a.data.players.map((p, i) => (
          <button key={p.id} className="chip" aria-pressed={p.id === a.meId || p.id === a.partnerId}
            style={{ height: 'auto', padding: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', borderRadius: 12 }}
            onClick={() => (picking || !a.meId ? void choose(p.id) : undefined)}>
            {p.thumbnail ? <img src={p.thumbnail} alt="" style={{ height: 72, borderRadius: 6 }} /> : <div style={{ height: 72, width: 36 }} />}
            <span className="small">{names[i]}</span>
          </button>
        ))}
      </div>
      {a.meId && !picking && <button className="btn small ghost" onClick={() => setPicking('me')}>Change who's who</button>}

      <button className="btn primary block" style={{ marginTop: 12 }} onClick={() => setPlaying(true)}>▶ Watch with point markers</button>

      {hasRallies && (
        <div className="chips" style={{ marginTop: 12 }} role="group" aria-label="Which part of the video">
          <button className="chip" aria-pressed={scope === 'rallies'} onClick={() => setScope('rallies')}>Points only</button>
          <button className="chip" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Whole video</button>
        </div>
      )}
      {me ? (
        <>
          <h3>You</h3>
          <StatsBlock s={me.stats} />
          {partner && <><h3>Partner</h3><StatsBlock s={partner.stats} compact /></>}
          <h3>Where you stood</h3>
          <Heatmap rows={me.heatmap.rows} label="Heatmap of where you stood" />
          {me.shots && Object.keys(me.shots).length > 0 && (
            <>
              <h3>Your shots (rough guesses)</h3>
              <div className="stat-grid">{Object.entries(me.shots).map(([k, v]) => <Stat key={k} value={String(v)} label={SHOT_LABEL[k] ?? k} />)}</div>
            </>
          )}
        </>
      ) : <p className="empty">Pick which player is you to see your stats.</p>}

      <h3>Points</h3>
      <div className="stat-grid">
        <Stat value={String(a.data.rallies.length)} label="Points found" />
        <Stat value={`${ts.won}–${ts.lost}`} label="Won–lost (tagged)" />
        <Stat value={String(ts.winners)} label="Winners" />
        <Stat value={`${ts.forced}/${ts.unforced}`} label="Forced / unforced errors" />
        <Stat value={String(ts.starred)} label="★ Starred for highlights" />
      </div>
      <p className="small muted">Tag and ★ star points while watching. {ts.tagged} of {a.data.rallies.length} tagged.</p>

      <h3>Report and highlights</h3>
      <p className="small">Save your tags and stars to Drive (CourtLog folder), then run the Colab notebook again. It makes a PDF report for all four players and a clip for each ★ point, plus a highlights reel.</p>
      <button className="btn primary block" onClick={async () => {
        try {
          const msg = await saveAppData(a, tags, matches.find((m) => m.id === a.matchId));
          if (msg) toast(msg);
        } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
      }}>Save tags to Drive</button>
      <button className="btn small danger" style={{ marginTop: 12 }}
        onClick={async () => { await videoStore().remove(a.id); toast('Analysis removed. It is still in video backups.'); onClose(); }}>Remove this analysis</button>
    </Sheet>
  );
}

function StatsBlock({ s, compact }: { s: PlayerStatsJson; compact?: boolean }) {
  const z = s.zones;
  return (
    <>
      <div className="stat-grid">
        <Stat value={`${Math.round(s.distanceMetres)} m`} label="Distance covered" />
        <Stat value={`${Math.round(z.netPct)}%`} label="At the net" />
        {!compact && <Stat value={`${Math.round(z.transitionPct)}%`} label="Mid-court" />}
        <Stat value={`${Math.round(z.backPct)}%`} label="At the back" />
        {!compact && s.averagePosition && <Stat value={`${s.averagePosition.y.toFixed(1)} m`} label="Avg distance from your baseline" />}
        {!compact && s.averagePosition && <Stat value={`${s.averagePosition.x.toFixed(1)} m`} label="Avg distance from your left wall" />}
      </div>
      <div className="stack" role="img" aria-label={`Net ${Math.round(z.netPct)}%, mid ${Math.round(z.transitionPct)}%, back ${Math.round(z.backPct)}%`} style={{ marginTop: 8 }}>
        <div style={{ width: `${z.netPct}%`, background: '#0057B8' }} />
        <div style={{ width: `${z.transitionPct}%`, background: '#7FA8D9' }} />
        <div style={{ width: `${z.backPct}%`, background: '#00234C' }} />
      </div>
    </>
  );
}
