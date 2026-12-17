import { useEffect, useMemo, useRef, useState } from 'react';
import { nextRallyStart, positionsAt, rallyAt } from '../../video/analysis';
import type { PointEnding, PointOutcome, PointTag, VideoAnalysis } from '../../video/db';
import { videoFingerprint } from '../../video/fingerprint';
import { useApp } from '../AppContext';
import { MiniMap } from './MiniMap';
import { mmss, playerNames, SHOT_LABEL } from './names';
import { videoStore } from './useVideo';

type Filter = 'all' | 'won' | 'lost' | 'my-winners' | 'my-errors' | 'untagged';

/**
 * Plays the match video straight from the file on this device (nothing is copied or uploaded),
 * with a timeline of points, the last shot of each point, and quick tags.
 */
export function Playback({ analysis: a, tags, onTagged, onClose }: { analysis: VideoAnalysis; tags: PointTag[]; onTagged: () => Promise<void>; onClose: () => void }) {
  const { toast } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const [ralliesOnly, setRalliesOnly] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const ref = useRef<HTMLVideoElement>(null);
  const rallies = a.data.rallies;
  const names = playerNames(a);
  const dur = a.data.video.durationSeconds || rallies.at(-1)?.end || 1;
  const tagOf = useMemo(() => new Map(tags.map((x) => [x.rallyIndex, x])), [tags]);
  const lastShot = useMemo(() => rallies.map((r) => {
    const inR = a.data.shots.filter((s) => s.t >= r.start && s.t <= r.end);
    return inR.find((s) => s.lastOfRally) ?? inR.at(-1) ?? null;
  }), [a, rallies]);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setUrl(URL.createObjectURL(f));
    try {
      const fp = await videoFingerprint(f);
      setWarn(fp === a.data.video.fingerprint ? null : `This doesn't look like the analysed video (${a.data.video.fileName}). Markers may not line up.`);
    } catch {
      setWarn(null);
    }
  };

  const seek = (s: number) => { if (ref.current) { ref.current.currentTime = s; void ref.current.play().catch(() => undefined); } };
  const cur = rallyAt(rallies, t);
  const curIdx = cur >= 0 ? cur : rallies.findIndex((r) => r.start > t);

  const onTime = () => {
    const v = ref.current;
    if (!v) return;
    setT(v.currentTime);
    if (ralliesOnly && !v.paused && rallyAt(rallies, v.currentTime) < 0) {
      const n = nextRallyStart(rallies, v.currentTime);
      if (n === null) v.pause(); else v.currentTime = n;
    }
  };

  const isMine = (k: number) => {
    const ls = lastShot[k];
    const who = tagOf.get(k)?.lastShotBy ?? ls?.player ?? null;
    return who !== null && who === a.meId;
  };
  const visible = rallies.map((_, k) => k).filter((k) => {
    const tg = tagOf.get(k);
    switch (filter) {
      case 'won': return tg?.outcome === 'won';
      case 'lost': return tg?.outcome === 'lost';
      case 'my-winners': return tg?.ending === 'winner' && isMine(k);
      case 'my-errors': return (tg?.ending === 'forced' || tg?.ending === 'unforced') && isMine(k);
      case 'untagged': return !tg?.outcome && !tg?.ending;
      default: return true;
    }
  });

  const tag = async (k: number, patch: { outcome?: PointOutcome | null; ending?: PointEnding | null; lastShotBy?: number | null }) => {
    try { await videoStore().tagPoint(a, k, patch); await onTagged(); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
  };

  const tg = cur >= 0 ? tagOf.get(cur) : undefined;
  const ls = cur >= 0 ? lastShot[cur] : null;
  const lastBy = tg?.lastShotBy ?? ls?.player ?? null;

  return (
    <div className="playback" role="dialog" aria-modal="true" aria-label="Match playback">
      <div className="playback-head">
        <button className="btn small ghost" onClick={onClose}>‹ Back</button>
        <strong>{a.data.video.fileName}</strong>
      </div>
      {!url ? (
        <div className="card">
          <p>Choose the match video on this device. It plays straight from the file and isn't copied or uploaded.</p>
          <label className="btn primary block">Choose video<input type="file" accept="video/*" hidden onChange={(e) => void pick(e.target.files?.[0])} /></label>
        </div>
      ) : (
        <>
          <div style={{ position: 'relative' }}>
            <video ref={ref} src={url} controls playsInline style={{ width: '100%', background: '#000', borderRadius: 12 }} onTimeUpdate={onTime} onSeeked={onTime} />
          </div>
          {warn && <p className="small" style={{ color: 'var(--loss)' }}>{warn}</p>}

          <div className="timeline" onPointerDown={(e) => { const b = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - b.left) / b.width) * dur); }}
            role="slider" aria-label="Match timeline" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} tabIndex={0}>
            {rallies.map((r, k) => {
              const tk = tagOf.get(k);
              const cls = tk?.outcome === 'won' ? 'won' : tk?.outcome === 'lost' ? 'lost' : '';
              return <div key={k} className={`seg ${cls}`} style={{ left: `${(r.start / dur) * 100}%`, width: `${Math.max(0.3, ((r.end - r.start) / dur) * 100)}%` }} />;
            })}
            {lastShot.map((s, k) => s && <div key={`s${k}`} className={`tick ${s.player === a.meId ? 'me' : ''}`} style={{ left: `${(s.t / dur) * 100}%` }} />)}
            <div className="now" style={{ left: `${(t / dur) * 100}%` }} />
          </div>

          <div className="btn-row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <button className="btn small" disabled={curIdx <= 0 && cur <= 0} onClick={() => { const k = cur >= 0 ? cur - 1 : curIdx - 1; const r = rallies[Math.max(0, k)]; if (r) seek(r.start); }}>◀ Point</button>
            <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={ralliesOnly} onChange={(e) => setRalliesOnly(e.target.checked)} /> Points only
            </label>
            <button className="btn small" disabled={curIdx < 0 || (cur >= 0 && cur >= rallies.length - 1)} onClick={() => { const k = cur >= 0 ? cur + 1 : curIdx; const r = rallies[k]; if (r) seek(r.start); }}>Point ▶</button>
          </div>

          <div className="card" style={{ marginTop: 10 }}>
            {a.data.tracks && <div style={{ float: 'right', marginLeft: 8 }}><MiniMap positions={positionsAt(a.data, t)} names={names} /></div>}
            {cur < 0 ? <p className="small muted">Between points. {rallies.length} points found.</p> : (
              <>
                <p><strong>Point {cur + 1} of {rallies.length}</strong> <span className="small muted">({mmss(rallies[cur]!.start)}, {rallies[cur]!.hits.length} shots)</span></p>
                <p className="small">Last shot: {lastBy ? <strong>{names[lastBy - 1]}</strong> : 'not detected'}{ls ? ` · ${SHOT_LABEL[ls.type] ?? ls.type} (guess)` : ''}</p>
                <div className="chips" role="group" aria-label="Who won the point">
                  <button className="chip" aria-pressed={tg?.outcome === 'won'} onClick={() => void tag(cur, { outcome: tg?.outcome === 'won' ? null : 'won' })}>We won</button>
                  <button className="chip" aria-pressed={tg?.outcome === 'lost'} onClick={() => void tag(cur, { outcome: tg?.outcome === 'lost' ? null : 'lost' })}>We lost</button>
                </div>
                <div className="chips" role="group" aria-label="How the point ended" style={{ marginTop: 6 }}>
                  {(['winner', 'forced', 'unforced'] as PointEnding[]).map((e) => (
                    <button key={e} className="chip" aria-pressed={tg?.ending === e} onClick={() => void tag(cur, { ending: tg?.ending === e ? null : e })}>
                      {e === 'winner' ? 'Winner' : e === 'forced' ? 'Forced error' : 'Unforced error'}
                    </button>
                  ))}
                </div>
                <label className="small" style={{ display: 'block', marginTop: 6 }}>Last shot played by
                  <select value={lastBy ?? ''} onChange={(e) => void tag(cur, { lastShotBy: e.target.value ? Number(e.target.value) : null })} style={{ marginLeft: 6, minHeight: 36 }}>
                    <option value="">Unknown</option>
                    {names.map((n, i) => <option key={i} value={i + 1}>{n}</option>)}
                  </select>
                </label>
              </>
            )}
            <div style={{ clear: 'both' }} />
          </div>

          <div className="chips" style={{ marginTop: 10 }} role="group" aria-label="Filter points">
            {([['all', 'All'], ['won', 'Won'], ['lost', 'Lost'], ['my-winners', 'My winners'], ['my-errors', 'My errors'], ['untagged', 'Untagged']] as [Filter, string][]).map(([f, l]) => (
              <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{l}</button>
            ))}
          </div>
          <div className="point-list">
            {visible.length === 0 ? <p className="small muted">No points match.</p> : visible.map((k) => {
              const r = rallies[k]!, tk = tagOf.get(k);
              return (
                <button key={k} className="list-item" aria-current={k === cur} onClick={() => seek(r.start)}>
                  <span className="mono">{mmss(r.start)}</span>
                  <span className="grow">Point {k + 1}{tk?.outcome ? ` · ${tk.outcome === 'won' ? 'won' : 'lost'}` : ''}{tk?.ending ? ` · ${tk.ending === 'winner' ? 'winner' : tk.ending + ' error'}` : ''}</span>
                  <span className="small muted">{Math.round(r.end - r.start)}s</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
