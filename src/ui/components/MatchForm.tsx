import { useMemo, useState } from 'react';
import { addDays, formatUkLong, isIsoDate, todayIso } from '../../domain/dates';
import { chronological, scoreLabel, validateMatch } from '../../domain/match';
import type { Match, MatchInput } from '../../domain/types';
import { ValidationError } from '../../data/store';
import { useApp } from '../AppContext';
import { Sheet } from './Sheet';

function Stepper({ label, value, onChange, min, max, step = 1, format = String }: {
  label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; format?: (n: number) => string;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
  return (
    <div className="field">
      <div className="field-label" id={`${label}-l`}>{label}</div>
      <div className="stepper" role="group" aria-labelledby={`${label}-l`}>
        <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} onClick={() => onChange(clamp(value - step))} disabled={value <= min}>−</button>
        <span className="val" aria-live="polite">{format(value)}</span>
        <button type="button" aria-label={`Increase ${label.toLowerCase()}`} onClick={() => onChange(clamp(value + step))} disabled={value >= max}>+</button>
      </div>
    </div>
  );
}

function RatingSlider({ label, value, onChange, step }: { label: string; value: number | null; onChange: (v: number | null) => void; step: number }) {
  const id = `r-${label.replace(/\W/g, '')}`;
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        <span>
          <output htmlFor={id}>{value === null ? 'Not rated' : value}</output>
          {value !== null && (
            <button type="button" className="btn ghost small" onClick={() => onChange(null)}>Clear</button>
          )}
        </span>
      </label>
      <input
        id={id}
        type="range"
        min={1}
        max={10}
        step={step}
        value={value ?? (step === 1 ? 5 : 5.5)}
        className={value === null ? 'range-off' : ''}
        aria-valuetext={value === null ? 'Not rated' : String(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={(e) => value === null && onChange(Number((e.target as HTMLInputElement).value))}
      />
    </div>
  );
}

export function MatchForm({ match, onClose }: { match?: Match; onClose: () => void }) {
  const { matches, reload, toast, store } = useApp();
  const today = todayIso();
  const last = useMemo(() => chronological(matches).at(-1), [matches]);
  const partners = useMemo(() => [...new Set(matches.map((m) => m.partner).filter((p): p is string => !!p))].sort(), [matches]);

  const [f, setF] = useState<MatchInput>(() =>
    match
      ? { date: match.date, setsPlayed: match.setsPlayed, setsWon: match.setsWon, hours: match.hours, opponentRating: match.opponentRating, performanceRating: match.performanceRating, partner: match.partner ?? '', notes: match.notes ?? '' }
      : { date: today, setsPlayed: last?.setsPlayed ?? 3, setsWon: Math.min(last?.setsPlayed ?? 3, 2), hours: last?.hours ?? 1.5, opponentRating: null, performanceRating: null, partner: last?.partner ?? '', notes: '' },
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof MatchInput>(k: K, v: MatchInput[K]) => setF((s) => ({ ...s, [k]: v }));

  const save = async () => {
    const problems = validateMatch(f, { today, strictSteps: true });
    if (problems.length) return setErrors(problems);
    setSaving(true);
    try {
      if (match) await store.updateMatch(match.id, f);
      else await store.addMatch(f);
      await reload();
      toast(match ? 'Match updated' : `Match logged: ${scoreLabel(f)}`);
      onClose();
    } catch (e) {
      setErrors(e instanceof ValidationError ? e.problems : [e instanceof Error ? e.message : String(e)]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title={match ? 'Edit match' : 'Log match'} onClose={onClose}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field">
          <label htmlFor="date">Date</label>
          <div className="chips" style={{ marginBottom: 8 }}>
            {[['Today', today], ['Yesterday', addDays(today, -1)]].map(([l, d]) => (
              <button key={l} type="button" className="chip" aria-pressed={f.date === d} onClick={() => set('date', d!)}>{l}</button>
            ))}
          </div>
          <input id="date" className="input" type="date" value={f.date} max={today} required onChange={(e) => set('date', e.target.value)} />
          {isIsoDate(f.date) && <div className="small muted" style={{ marginTop: 4 }}>{formatUkLong(f.date)}</div>}
        </div>

        <div className="two-col">
          <Stepper label="Sets played" value={f.setsPlayed} min={1} max={9} onChange={(n) => setF((s) => ({ ...s, setsPlayed: n, setsWon: Math.min(s.setsWon, n) }))} />
          <Stepper label="Sets won" value={f.setsWon} min={0} max={f.setsPlayed} onChange={(n) => set('setsWon', n)} />
        </div>
        <p className="preview-score" aria-live="polite" style={{ margin: '0 0 4px' }}>{scoreLabel(f)}</p>

        <Stepper label="Hours" value={f.hours} min={0.25} max={8} step={0.25} onChange={(n) => set('hours', n)} format={(n) => n.toFixed(2).replace(/0$/, '')} />
        <RatingSlider label="Opponent rating" step={0.5} value={f.opponentRating} onChange={(v) => set('opponentRating', v)} />
        <RatingSlider label="My performance" step={1} value={f.performanceRating} onChange={(v) => set('performanceRating', v)} />

        <div className="field">
          <label htmlFor="partner">Partner <span className="muted small">optional</span></label>
          <input id="partner" className="input" list="partners" value={f.partner} autoComplete="off" onChange={(e) => set('partner', e.target.value)} />
          <datalist id="partners">{partners.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
        <div className="field">
          <label htmlFor="notes">Notes <span className="muted small">optional</span></label>
          <textarea id="notes" className="input" value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </div>
        {errors.map((e) => <p key={e} className="error-text" role="alert">{e}</p>)}
        <button className="btn primary block" type="submit" disabled={saving}>{match ? 'Save changes' : 'Save match'}</button>
      </form>
    </Sheet>
  );
}
