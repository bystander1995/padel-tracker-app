import { useState } from 'react';
import { formatUkLong } from '../../domain/dates';
import { chronological, resultOf, setsLost } from '../../domain/match';
import type { Match } from '../../domain/types';
import { useApp } from '../AppContext';
import { hoursText, ratingText, ResultBadge } from './bits';
import { EditIcon, TrashIcon } from './Icons';
import { MatchForm } from './MatchForm';

export function MatchRow({ m, actions }: { m: Match; actions?: React.ReactNode }) {
  return (
    <div className="match-row">
      <ResultBadge result={resultOf(m)} />
      <div className="match-main">
        <div className="top">
          <span>{formatUkLong(m.date)}</span>
          <span className="mono">{m.setsWon}–{setsLost(m)}</span>
        </div>
        <div className="meta">
          <span>{hoursText(m.hours)}</span>
          {m.partner && <span>with {m.partner}</span>}
          <span>Opp {ratingText(m.opponentRating)}</span>
          <span>Me {ratingText(m.performanceRating)}</span>
        </div>
        {m.notes && <div className="notes">{m.notes}</div>}
      </div>
      {actions}
    </div>
  );
}

export function MatchHistory() {
  const { matches, run, toast } = useApp();
  const [limit, setLimit] = useState(15);
  const [editing, setEditing] = useState<Match | null>(null);
  const list = chronological(matches).reverse();

  const remove = async (m: Match) => {
    const done = await run(async (s) => {
      await s.deleteMatch(m.id);
      return true;
    });
    if (!done) return;
    toast('Match deleted', { label: 'Undo', run: () => run((s) => s.restoreMatch(m.id)).then(() => undefined) });
  };

  return (
    <section className="card" aria-labelledby="hist-h">
      <h2 id="hist-h">Match history</h2>
      {!list.length && <p className="empty">No matches yet. Tap “Log match” to add your first.</p>}
      {list.slice(0, limit).map((m) => (
        <MatchRow
          key={m.id}
          m={m}
          actions={
            <div className="row-actions">
              <button aria-label={`Edit match on ${formatUkLong(m.date)}`} onClick={() => setEditing(m)}><EditIcon width={20} /></button>
              <button aria-label={`Delete match on ${formatUkLong(m.date)}`} onClick={() => void remove(m)}><TrashIcon width={20} /></button>
            </div>
          }
        />
      ))}
      {list.length > limit && (
        <button className="btn block" onClick={() => setLimit((l) => l + 30)}>Show more ({list.length - limit} older)</button>
      )}
      {editing && <MatchForm match={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
