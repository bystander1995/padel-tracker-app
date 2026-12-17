import { useMemo, useState } from 'react';
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { addMonths, formatMonth, formatUk, monthKey } from '../../domain/dates';
import { fatiguePoints, fmt, monthSummary, pct, ratingMismatches, restPoints, type ScatterPoint } from '../../domain/stats';
import { useApp } from '../AppContext';
import { prefersReducedMotion, recordText, Stat } from '../components/bits';
import { ChevronLeft, ChevronRight } from '../components/Icons';
import { MatchRow } from '../components/MatchHistory';
import { C, RESULT_COLOR } from '../theme';
import { IS_BETA } from '../../flavour';
import { CalibrateVideo } from '../video/CalibrateVideo';
import { VideoSection } from '../video/VideoSection';

export function More() {
  const { matches } = useApp();
  const fatigue = useMemo(() => fatiguePoints(matches), [matches]);
  const rest = useMemo(() => restPoints(matches), [matches]);
  const mism = useMemo(() => ratingMismatches(matches), [matches]);
  return (
    <>
      {IS_BETA && <VideoSection />}
      {IS_BETA && <CalibrateVideo />}
      <MonthlySummary />
      <section className="card" aria-labelledby="fat-h">
        <h2 id="fat-h">Fatigue vs performance</h2>
        <p className="small muted">Hours played in the 7 days up to each match, against your rating for it.</p>
        {fatigue.length < 3 ? <p className="empty">Needs at least 3 rated matches.</p> : <Scatterplot data={fatigue} xLabel="Hours in last 7 days" />}
      </section>
      <section className="card" aria-labelledby="rest-h">
        <h2 id="rest-h">Rest vs performance</h2>
        <p className="small muted">Days since your previous match, against your rating.</p>
        {rest.length < 3 ? <p className="empty">Needs at least 3 rated matches.</p> : <Scatterplot data={rest} xLabel="Days since previous match" />}
      </section>
      <section className="card" aria-labelledby="mm-h">
        <h2 id="mm-h">Rating mismatches</h2>
        <h3>Played well (7+) but lost</h3>
        {mism.highLosses.length ? mism.highLosses.map((m) => <MatchRow key={m.id} m={m} />) : <p className="small muted">None.</p>}
        <h3>Rated 4 or lower but won</h3>
        {mism.lowWins.length ? mism.lowWins.map((m) => <MatchRow key={m.id} m={m} />) : <p className="small muted">None.</p>}
      </section>
    </>
  );
}

function MonthlySummary() {
  const { matches, goals, store, run } = useApp();
  const current = monthKey(store.today());
  const [month, setMonth] = useState(current);
  const s = useMemo(() => monthSummary(matches, month), [matches, month]);
  const goal = goals.find((g) => g.month === month);
  const editable = month >= current;
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const progress = goal ? Math.min(1, s.hours / goal.hours) : 0;

  const saveGoal = async () => {
    const n = draft.trim() === '' ? null : Number(draft);
    if (n !== null && (!Number.isFinite(n) || n < 0)) return;
    await run((st) => st.setGoal(month, n));
    setEditing(false);
  };

  return (
    <section className="card" aria-labelledby="ms-h">
      <div className="month-nav">
        <button className="icon-btn" aria-label="Previous month" onClick={() => { setMonth(addMonths(month, -1)); setEditing(false); }}><ChevronLeft /></button>
        <h2 id="ms-h">{formatMonth(month)}</h2>
        <button className="icon-btn" aria-label="Next month" onClick={() => { setMonth(addMonths(month, 1)); setEditing(false); }}><ChevronRight /></button>
      </div>
      <div className="stat-grid">
        <Stat value={String(s.record.matches)} label="Matches" />
        <Stat value={fmt(s.hours, 1)} label="Hours" />
        <Stat value={`${s.record.wins}–${s.record.draws}–${s.record.losses}`} label="W–D–L" />
        <Stat value={pct(s.record.winRate)} label="Win %" />
        <Stat value={`${s.sets.won}–${s.sets.lost}`} label="Sets won–lost" />
        <Stat value={pct(s.sets.winPct)} label="Set win %" />
      </div>
      <h3>Hours target</h3>
      {goal ? (
        <>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={goal.hours} aria-valuenow={Number(s.hours.toFixed(2))} aria-label="Hours towards target">
            <div style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="small"><span className="mono">{fmt(s.hours, 1)} / {goal.hours}h</span> {progress >= 1 ? '· Target reached 🎉' : ''}</p>
        </>
      ) : (
        <p className="small muted">{editable ? 'No target set for this month.' : 'No target was set.'}</p>
      )}
      {editable && !editing && (
        <button className="btn small" onClick={() => { setDraft(goal ? String(goal.hours) : ''); setEditing(true); }}>
          {goal ? 'Change target' : 'Set a target'}
        </button>
      )}
      {editable && editing && (
        <form className="btn-row" onSubmit={(e) => { e.preventDefault(); void saveGoal(); }}>
          <label className="sr-only" htmlFor="goal">Target hours</label>
          <input id="goal" className="input" style={{ maxWidth: 140 }} type="number" inputMode="decimal" min={0} step={0.5} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Hours" autoFocus />
          <button className="btn small primary" type="submit">Save</button>
          <button className="btn small ghost" type="button" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      )}
      {!editable && <p className="small muted">Past months are read-only.</p>}
      <p className="sr-only">Record {recordText(s.record)}</p>
    </section>
  );
}

function Scatterplot({ data, xLabel }: { data: ScatterPoint[]; xLabel: string }) {
  const anim = !prefersReducedMotion();
  const groups = (['W', 'D', 'L'] as const).map((r) => ({ r, pts: data.filter((p) => p.result === r) }));
  return (
    <>
      <div className="chart" role="img" aria-label={`Scatter chart of ${xLabel.toLowerCase()} against personal rating`}>
        <ResponsiveContainer>
          <ScatterChart margin={{ top: 8, right: 8, bottom: 18, left: -24 }}>
            <CartesianGrid stroke={C.border} />
            <XAxis type="number" dataKey="x" name={xLabel} tick={{ fontSize: 11, fill: C.muted }} label={{ value: xLabel, position: 'insideBottom', offset: -10, fontSize: 12, fill: C.muted }} />
            <YAxis type="number" dataKey="y" name="Rating" domain={[1, 10]} ticks={[1, 4, 7, 10]} tick={{ fontSize: 11, fill: C.muted }} />
            <ZAxis range={[60, 60]} />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              content={({ payload }) => {
                const p = payload?.[0]?.payload as ScatterPoint | undefined;
                return p ? <div className="toast" style={{ width: 'auto' }}>{formatUk(p.date)} · {p.x} → {p.y}</div> : null;
              }}
            />
            {groups.map((g) => (
              <Scatter key={g.r} data={g.pts} fill={RESULT_COLOR[g.r]} stroke={g.r === 'D' ? C.muted : undefined} isAnimationActive={anim} />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <div className="legend">
        <span><i style={{ background: RESULT_COLOR.W }} />Win</span>
        <span><i style={{ background: RESULT_COLOR.D }} />Draw</span>
        <span><i style={{ background: RESULT_COLOR.L }} />Loss</span>
      </div>
    </>
  );
}
