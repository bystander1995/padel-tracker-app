import { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatUk } from '../../domain/dates';
import { RESULT_LABEL } from '../../domain/match';
import {
  avgOpponent, avgPersonal, byOpponentRating, byPartner, currentStreak, fmt, hoursRate, longestStreak, pct, recentForm,
  record, setTotals, totalHours, trend, type TrendPoint,
} from '../../domain/stats';
import { backupStatus } from '../../data/reminders';
import { useBackup } from '../actions';
import { useApp } from '../AppContext';
import { prefersReducedMotion, recordBreakdown, recordKey, recordText, StackedBar, Stat } from '../components/bits';
import { MatchHistory } from '../components/MatchHistory';
import { C, RESULT_COLOR } from '../theme';

export function Dashboard() {
  const { matches, lastBackupAt, store } = useApp();
  const backup = useBackup();
  const today = store.today();
  const s = useMemo(() => {
    const rec = record(matches);
    return {
      rec,
      sets: setTotals(matches),
      streak: currentStreak(matches),
      avgP: avgPersonal(matches),
      avgO: avgOpponent(matches),
      hours: totalHours(matches),
      rate: hoursRate(matches, today),
      bestW: longestStreak(matches, 'W'),
      bestL: longestStreak(matches, 'L'),
      form: recentForm(matches),
      opp: byOpponentRating(matches),
      partners: byPartner(matches),
      trend: trend(matches),
      status: backupStatus(matches, lastBackupAt, new Date()),
    };
  }, [matches, lastBackupAt, today]);

  return (
    <>
      {s.status.due && (
        <div className="banner" role="note">
          <p>
            {s.status.daysSince === null
              ? 'You haven’t made a backup yet. '
              : s.status.matchesSince >= 10
                ? `${s.status.matchesSince} matches added since your last backup. `
                : `It’s been ${s.status.daysSince} days since your last backup. `}
            Save a copy somewhere safe.
          </p>
          <button className="btn small navy" onClick={() => void backup()}>Back up</button>
        </div>
      )}

      <section className="hero" aria-label="Scoreboard">
        <div className="hero-top">
          <div>
            <div className="hero-label">Set win %</div>
            <div className="hero-big">{pct(s.sets.winPct)}</div>
          </div>
          <div className="hero-record">
            <div className="hero-label">Record {recordKey(s.rec)}</div>
            <b>{recordText(s.rec)}</b>
          </div>
        </div>
        <div className="hero-row">
          <div className="hero-cell"><span className="hero-label">Match win</span><b>{pct(s.rec.winRate)}</b></div>
          <div className="hero-cell">
            <span className="hero-label">Streak</span>
            <b>{s.streak ? `${s.streak.result}${s.streak.count}` : '—'}</b>
          </div>
          <div className="hero-cell"><span className="hero-label">Matches</span><b>{s.rec.matches}</b></div>
        </div>
      </section>

      <section className="card" aria-labelledby="at-h">
        <h2 id="at-h">All-time</h2>
        <div className="stat-grid">
          <Stat value={fmt(s.avgP)} label="Avg personal rating" />
          <Stat value={fmt(s.avgO)} label="Avg opponent rating" />
          <Stat value={fmt(s.hours, 1)} label="Total hours" />
          <Stat value={fmt(s.rate.perDay, 2)} label="Hours per day" />
          <Stat value={fmt(s.rate.perWeek, 1)} label="Hours per week" />
          <Stat value={String(s.sets.played)} label="Sets played" />
          <Stat value={`${s.sets.won}–${s.sets.lost}`} label="Sets won–lost" />
          <Stat value={pct(s.sets.winPct, 1)} label="Set win %" />
        </div>
      </section>

      <section className="card" aria-labelledby="pb-h">
        <h2 id="pb-h">Personal bests & form</h2>
        <div className="stat-grid">
          <Stat value={String(s.bestW)} label="Longest win streak" />
          <Stat value={String(s.bestL)} label="Longest losing streak" />
          <div className="stat">
            <div className="v">
              {s.form ? fmt(s.form.recent) : '—'}{' '}
              {s.form && Math.abs(s.form.delta) >= 0.05 && (
                <span className={s.form.delta > 0 ? 'up' : 'down'} aria-label={s.form.delta > 0 ? 'up' : 'down'}>
                  {s.form.delta > 0 ? '▲' : '▼'}
                </span>
              )}
            </div>
            <div className="l">
              Recent form (last {s.form?.count ?? 5} rated){s.form && ` vs ${fmt(s.form.allTime)} all-time`}
            </div>
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="opp-h">
        <h2 id="opp-h">Win rate vs opponent strength</h2>
        {!s.opp.length && <p className="empty">Rate your opponents to see this.</p>}
        {s.opp.map((r) => (
          <div className="opp-row" key={r.key}>
            <div className="opp-head">
              <b>Opp {r.rating}</b>
              <span className="small muted">{r.matches} match{r.matches === 1 ? '' : 'es'} · avg me {fmt(r.avgPersonal)}</span>
            </div>
            <StackedBar r={r} />
            <div className="opp-meta"><span>{recordBreakdown(r)}</span></div>
          </div>
        ))}
        <Legend />
      </section>

      <section className="card" aria-labelledby="pt-h">
        <h2 id="pt-h">By partner</h2>
        {!s.partners.length ? (
          <p className="empty">Add a partner when logging a match to see this.</p>
        ) : (
          <table className="simple">
            <thead><tr><th>Partner</th><th className="num">Matches</th><th className="num">Win %</th><th className="num">Avg me</th></tr></thead>
            <tbody>
              {s.partners.map((p) => (
                <tr key={p.key}><td>{p.key}</td><td className="num">{p.matches}</td><td className="num">{pct(p.winRate)}</td><td className="num">{fmt(p.avgPersonal)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" aria-labelledby="tr-h">
        <h2 id="tr-h">Performance trend</h2>
        {s.trend.length < 2 ? <p className="empty">Log a couple of matches to see your trend.</p> : <TrendChart data={s.trend} />}
      </section>

      <MatchHistory />
    </>
  );
}

function Legend() {
  return (
    <div className="legend">
      <span><i style={{ background: RESULT_COLOR.W }} />Win</span>
      <span><i style={{ background: RESULT_COLOR.D }} />Draw</span>
      <span><i style={{ background: RESULT_COLOR.L }} />Loss</span>
    </div>
  );
}

function TrendChart({ data }: { data: TrendPoint[] }) {
  const anim = !prefersReducedMotion();
  return (
    <>
      <div className="chart" role="img" aria-label="Line chart of personal rating over time, with opponent rating dashed">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -24 }}>
            <CartesianGrid stroke={C.border} vertical={false} />
            <XAxis dataKey="index" tickFormatter={(i: number) => formatUk(data[i]?.date ?? '').slice(0, 5)} tick={{ fontSize: 11, fill: C.muted }} minTickGap={24} />
            <YAxis domain={[1, 10]} ticks={[1, 4, 7, 10]} tick={{ fontSize: 11, fill: C.muted }} />
            <Tooltip
              labelFormatter={(i) => {
                const p = data[Number(i)];
                return p ? `${formatUk(p.date)} · ${RESULT_LABEL[p.result]}` : '';
              }}
            />
            <Line
              name="Opponent" dataKey="opponent" stroke={C.secondary} strokeDasharray="5 4" strokeWidth={2} dot={false}
              connectNulls={false} isAnimationActive={anim}
            />
            <Line
              name="Me" dataKey="personal" stroke={C.navy} strokeWidth={2.5} connectNulls={false} isAnimationActive={anim}
              dot={(props: { cx?: number; cy?: number; payload?: TrendPoint; index?: number }) => {
                const { cx, cy, payload, index } = props;
                if (cx === undefined || cy === undefined || !payload || payload.personal === null) return <g key={`d${index}`} />;
                return <circle key={`d${index}`} cx={cx} cy={cy} r={4.5} fill={RESULT_COLOR[payload.result]} stroke="#fff" strokeWidth={1.5} />;
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="legend">
        <span><i style={{ background: C.navy }} />Me (dots: <span className="up">win</span> / draw / <span className="down">loss</span>)</span>
        <span>- - Opponent</span>
      </div>
    </>
  );
}
