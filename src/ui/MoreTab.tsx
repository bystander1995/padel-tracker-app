import { useMemo, useState } from 'react';
import { addMonths, formatMonth, monthKey, todayISO } from '../domain/dates';
import { fatigue, fmtHours, fmtPct, mismatches, monthSummary, rest, active } from '../domain/stats';
import type { Match } from '../domain/types';
import { isGoalEditable, setGoal } from '../data/repo';
import { Card, Empty, Stat, useToast } from './components';
import { ResultScatter } from './charts';
import { recordText, MatchItem } from './Dashboard';
import { db, useGoals } from './hooks';

function MonthlySummary({ matches }: { matches: Match[] }) {
  const current = monthKey(todayISO());
  const [month, setMonth] = useState(current);
  const goals = useGoals();
  const toast = useToast();
  const s = monthSummary(matches, month);
  const goal = goals.find((g) => g.month === month);
  const editable = isGoalEditable(month);
  const [draft, setDraft] = useState('');
  const pct = goal ? Math.min(100, (s.hours / goal.hours) * 100) : 0;

  return (
    <Card>
      <div className="month-nav">
        <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}>‹</button>
        <h3 aria-live="polite">{formatMonth(month)}</h3>
        <button className="icon-btn" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}>›</button>
      </div>
      <div className="grid3" style={{ marginTop: 14 }}>
        <Stat label="Matches" value={s.matches} />
        <Stat label="Hours" value={fmtHours(s.hours)} />
        <Stat label={s.record.D ? 'W–D–L' : 'W–L'} value={recordText(s.record)} sub={`${fmtPct(s.record.winPct)} wins`} />
        <Stat label="Sets won" value={s.sets.won} />
        <Stat label="Sets lost" value={s.sets.lost} />
        <Stat label="Set win %" value={fmtPct(s.sets.winPct)} />
      </div>
      <div style={{ marginTop: 16 }}>
        <div className="row between small">
          <b>Hours target</b>
          <span className="mono">{goal ? `${fmtHours(s.hours)} / ${fmtHours(goal.hours)}` : editable ? 'Not set' : 'No target'}</span>
        </div>
        {goal && (
          <div className={`progress ${pct >= 100 ? 'done' : ''}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Hours target progress" style={{ marginTop: 6 }}>
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
        {editable && (
          <form
            className="row"
            style={{ marginTop: 10 }}
            onSubmit={async (e) => {
              e.preventDefault();
              const h = Number(draft);
              await setGoal(db(), month, draft === '' ? null : h);
              setDraft('');
              toast({ text: draft === '' || !(h > 0) ? 'Target cleared' : 'Target saved' });
            }}
          >
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step={0.5}
              placeholder={goal ? String(goal.hours) : 'Hours, e.g. 12'}
              aria-label={`Hours target for ${formatMonth(month)}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              style={{ flex: 1, width: 'auto' }}
            />
            <button className="pill" type="submit">{draft === '' && goal ? 'Clear' : 'Set'}</button>
          </form>
        )}
        {!editable && <p className="small muted" style={{ marginTop: 6 }}>Past months are read-only.</p>}
      </div>
    </Card>
  );
}

export function MoreTab({ matches }: { matches: Match[] }) {
  const fat = useMemo(() => fatigue(matches), [matches]);
  const rst = useMemo(() => rest(matches), [matches]);
  const mm = useMemo(() => mismatches(matches), [matches]);
  const rated = fat.length;
  return (
    <div className="stack">
      <MonthlySummary matches={matches} />
      <Card title="Fatigue vs performance">
        <p className="small muted" style={{ marginTop: -6 }}>Hours played in the 7 days up to each match (including it).</p>
        {rated >= 3 ? <ResultScatter data={fat} xLabel="Hours in last 7 days" xUnit="h" /> : <p className="muted small">Needs at least 3 rated matches ({rated} so far).</p>}
      </Card>
      <Card title="Rest vs performance">
        <p className="small muted" style={{ marginTop: -6 }}>Days since your previous match.</p>
        {rst.length >= 3 ? <ResultScatter data={rst} xLabel="Days of rest" xUnit="d" /> : <p className="muted small">Needs at least 3 rated matches after your first.</p>}
      </Card>
      <Card title="Rating mismatches">
        {active(matches).length === 0 ? (
          <Empty title="Nothing yet" />
        ) : (
          <>
            <h3 style={{ fontSize: '0.95rem', marginBottom: 4 }}>Played well (7+) but lost · {mm.highRatedLosses.length}</h3>
            <ul className="list-plain">{mm.highRatedLosses.map((m) => <MatchItem key={m.id} m={m} />)}</ul>
            {!mm.highRatedLosses.length && <p className="small muted">None.</p>}
            <h3 style={{ fontSize: '0.95rem', margin: '14px 0 4px' }}>Played poorly (4 or less) but won · {mm.lowRatedWins.length}</h3>
            <ul className="list-plain">{mm.lowRatedWins.map((m) => <MatchItem key={m.id} m={m} />)}</ul>
            {!mm.lowRatedWins.length && <p className="small muted">None.</p>}
          </>
        )}
      </Card>
    </div>
  );
}
