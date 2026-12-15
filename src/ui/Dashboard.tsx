import { useMemo, useState } from 'react';
import { formatDate } from '../domain/dates';
import { matchResult, setsLost, sortChrono } from '../domain/result';
import {
  active, byOpponentRating, byPartner, fmtHours, fmtNum, fmtPct, fmtRating, overview, trend, type Record3,
} from '../domain/stats';
import type { Match } from '../domain/types';
import { backupReminder } from '../data/backup';
import { restoreMatch, softDeleteMatch } from '../data/repo';
import { runBackup } from './backupActions';
import { Badge, Card, Empty, Stat, useToast, WDLBar } from './components';
import { TrendChart } from './charts';
import { db, useMeta } from './hooks';

export function recordText(r: Record3): string {
  return r.D > 0 ? `${r.W}–${r.D}–${r.L}` : `${r.W}–${r.L}`;
}

function BackupBanner({ matches }: { matches: Match[] }) {
  const meta = useMeta();
  const toast = useToast();
  const r = backupReminder(matches, meta);
  if (!r.due) return null;
  const why = r.daysSince === null ? "You haven't backed up yet." : r.newMatches >= 10 ? `${r.newMatches} new matches since your last backup.` : `Last backup ${r.daysSince} days ago.`;
  return (
    <div className="banner" role="status">
      <span className="small">
        <b>Time for a backup.</b> {why}
      </span>
      <button
        className="pill small primary"
        onClick={async () => {
          await runBackup();
          toast({ text: 'Backup downloaded' });
        }}
      >
        Back up
      </button>
    </div>
  );
}

function Hero({ matches, onShare }: { matches: Match[]; onShare: () => void }) {
  const o = useMemo(() => overview(matches), [matches]);
  const streak = o.streak ? `${o.streak.length}${o.streak.result}` : '—';
  return (
    <section className="card hero" aria-label="Scoreboard">
      <div className="hero-main">
        <div className="stat headline">
          <span className="label">Set win %</span>
          <span className="value">
            {o.sets.winPct === null ? '—' : Math.round(o.sets.winPct)}
            {o.sets.winPct !== null && <small>%</small>}
          </span>
          <span className="sub">{o.sets.won} won · {o.sets.lost} lost</span>
        </div>
        <div className="stat" style={{ textAlign: 'right' }}>
          <span className="label">Record {o.record.D > 0 ? 'W–D–L' : 'W–L'}</span>
          <span className="record">{recordText(o.record)}</span>
          <span className="sub">{fmtPct(o.record.winPct)} match win rate</span>
        </div>
      </div>
      <div className="hero-row">
        <Stat label="Streak" value={streak} />
        <Stat label="Matches" value={o.record.total} />
        <div className="stat" style={{ alignItems: 'flex-end', justifyContent: 'center' }}>
          <button className="pill small" onClick={onShare} disabled={!o.record.total}>
            Share
          </button>
        </div>
      </div>
    </section>
  );
}

function AllTime({ matches }: { matches: Match[] }) {
  const o = overview(matches);
  const delta = o.recentForm.delta;
  return (
    <>
      <Card title="All-time">
        <div className="grid3">
          <Stat label="Avg me" value={fmtNum(o.avgPersonal)} />
          <Stat label="Avg opp" value={fmtNum(o.avgOpponent)} />
          <Stat label="Hours" value={fmtNum(o.totalHours, o.totalHours % 1 ? 1 : 0)} />
          <Stat label="Hrs / day" value={fmtNum(o.hoursPerDay, 2)} />
          <Stat label="Hrs / week" value={fmtNum(o.hoursPerWeek, 1)} />
          <Stat label="Set win %" value={fmtPct(o.sets.winPct)} />
          <Stat label="Sets played" value={o.sets.played} />
          <Stat label="Sets won" value={o.sets.won} />
          <Stat label="Sets lost" value={o.sets.lost} />
        </div>
      </Card>
      <div className="grid2">
        <Card title="Bests">
          <div className="grid2">
            <Stat label="Win streak" value={o.longestWin} />
            <Stat label="Loss streak" value={o.longestLoss} />
          </div>
        </Card>
        <Card title="Recent form">
          <Stat
            label={`Last ${o.recentForm.count || 5} rated`}
            value={
              <>
                {fmtNum(o.recentForm.avg)}{' '}
                {delta !== null && Math.abs(delta) >= 0.05 && (
                  <span className={delta > 0 ? 'up' : 'down'} style={{ fontSize: '1.1rem' }} aria-label={delta > 0 ? 'up' : 'down'}>
                    {delta > 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}
                  </span>
                )}
              </>
            }
            sub={`vs ${fmtNum(o.avgPersonal)} all-time`}
          />
        </Card>
      </div>
    </>
  );
}

function OpponentStrength({ matches }: { matches: Match[] }) {
  const rows = byOpponentRating(matches);
  return (
    <Card title="Vs opponent strength">
      {rows.length === 0 ? (
        <p className="muted small">Rate your opponents to see how you do at each level.</p>
      ) : (
        rows.map((r) => (
          <div className="opp-row" key={r.rating}>
            <div className="opp-rating" aria-label={`Opponent rating ${r.rating}`}>{fmtRating(r.rating)}</div>
            <WDLBar W={r.W} D={r.D} L={r.L} />
            <div className="opp-meta">
              <span>
                <b>{r.W}W</b> ({fmtPct(r.winPct)}) <b>{r.D}D</b> ({fmtPct(r.drawPct)}) <b>{r.L}L</b> ({fmtPct(r.lossPct)})
              </span>
              <span>
                {r.total} {r.total === 1 ? 'match' : 'matches'} · me <b>{fmtNum(r.avgPersonal)}</b>
              </span>
            </div>
          </div>
        ))
      )}
    </Card>
  );
}

function Partners({ matches }: { matches: Match[] }) {
  const rows = byPartner(matches);
  if (!rows.length) return null;
  return (
    <Card title="By partner">
      <table className="data">
        <thead>
          <tr>
            <th>Partner</th>
            <th className="num">Matches</th>
            <th className="num">Win %</th>
            <th className="num">Avg me</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.partner}>
              <td>{r.partner}</td>
              <td className="num">{r.total}</td>
              <td className="num">{fmtPct(r.winPct)}</td>
              <td className="num">{fmtNum(r.avgPersonal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function MatchItem({ m, onEdit, onDelete }: { m: Match; onEdit?: () => void; onDelete?: () => void }) {
  const r = matchResult(m);
  return (
    <li className="match">
      <Badge result={r} />
      <div className="match-body">
        <div className="match-top">
          <span className="match-score">
            {m.setsWon}–{setsLost(m)}
          </span>
          <span className="small muted">{formatDate(m.date)}</span>
        </div>
        <div className="match-meta">
          <span>{fmtHours(m.hours)}</span>
          <span>me {fmtRating(m.performanceRating)}</span>
          <span>opp {fmtRating(m.opponentRating)}</span>
          {m.partner && <span>w/ {m.partner}</span>}
        </div>
        {m.notes && <div className="match-notes">{m.notes}</div>}
      </div>
      {(onEdit || onDelete) && (
        <div className="match-actions">
          {onEdit && <button className="link-btn" onClick={onEdit} aria-label={`Edit match on ${formatDate(m.date)}`}>Edit</button>}
          {onDelete && <button className="link-btn danger" onClick={onDelete} aria-label={`Delete match on ${formatDate(m.date)}`}>Delete</button>}
        </div>
      )}
    </li>
  );
}

function History({ matches, onEdit }: { matches: Match[]; onEdit: (m: Match) => void }) {
  const toast = useToast();
  const [limit, setLimit] = useState(20);
  const list = sortChrono(active(matches)).reverse();
  const del = async (m: Match) => {
    await softDeleteMatch(db(), m.id);
    toast({ text: 'Match deleted', action: { label: 'Undo', run: () => void restoreMatch(db(), m.id) } });
  };
  return (
    <Card title="Match history" extra={<span className="chip">{list.length}</span>}>
      <ul className="list-plain" style={{ margin: 0 }}>
        {list.slice(0, limit).map((m) => (
          <MatchItem key={m.id} m={m} onEdit={() => onEdit(m)} onDelete={() => void del(m)} />
        ))}
      </ul>
      {list.length > limit && (
        <button className="pill" style={{ width: '100%', marginTop: 8 }} onClick={() => setLimit((l) => l + 30)}>
          Show more
        </button>
      )}
    </Card>
  );
}

export function Dashboard({ matches, onLog, onEdit, onShare }: { matches: Match[]; onLog: () => void; onEdit: (m: Match) => void; onShare: () => void }) {
  const live = active(matches);
  const t = useMemo(() => trend(matches), [matches]);
  return (
    <div className="stack">
      <BackupBanner matches={matches} />
      <Hero matches={matches} onShare={onShare} />
      {live.length === 0 ? (
        <Card>
          <Empty title="No matches yet">
            <p>Log your first match to start tracking.</p>
            <button className="pill primary" onClick={onLog}>Log a match</button>
            <p className="small">Coming from a spreadsheet? Import it from Settings ⚙.</p>
          </Empty>
        </Card>
      ) : (
        <>
          <AllTime matches={matches} />
          <OpponentStrength matches={matches} />
          <Partners matches={matches} />
          <Card title="Performance trend">
            {t.some((p) => p.personal !== null) ? <TrendChart data={t} /> : <p className="muted small">Rate your performance to see the trend.</p>}
          </Card>
          <History matches={matches} onEdit={onEdit} />
        </>
      )}
    </div>
  );
}
