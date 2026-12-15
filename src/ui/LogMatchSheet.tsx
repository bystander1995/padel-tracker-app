import { useMemo, useState, type FormEvent } from 'react';
import { todayISO } from '../domain/dates';
import { matchResult, RESULT_LABEL, sortChrono } from '../domain/result';
import { active } from '../domain/stats';
import type { Match, MatchInput } from '../domain/types';
import { validateMatch } from '../domain/validate';
import { addMatch, updateMatch, ValidationError } from '../data/repo';
import { Sheet, useToast } from './components';
import { db, useMatches } from './hooks';

function Stepper({ label, value, min, max, step = 1, onChange, format }: {
  label: string; value: number; min: number; max: number; step?: number;
  onChange: (v: number) => void; format?: (v: number) => string;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="stepper" role="group" aria-label={label}>
        <button type="button" aria-label={`Decrease ${label}`} onClick={() => onChange(clamp(value - step))} disabled={value <= min}>−</button>
        <output aria-live="polite">{format ? format(value) : value}</output>
        <button type="button" aria-label={`Increase ${label}`} onClick={() => onChange(clamp(value + step))} disabled={value >= max}>+</button>
      </div>
    </div>
  );
}

function RatingSlider({ label, value, step, onChange }: {
  label: string; value: number | null; step: number; onChange: (v: number | null) => void;
}) {
  const id = label.replace(/\s/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        <span className="value-tag">{value === null ? 'Not rated' : step < 1 ? value.toFixed(1) : value}</span>
      </label>
      <div className="rating-row">
        <input
          id={id}
          type="range"
          min={1}
          max={10}
          step={step}
          value={value ?? 5.5}
          style={value === null ? { opacity: 0.4 } : undefined}
          onChange={(e) => onChange(Number(e.target.value))}
          onPointerDown={(e) => value === null && onChange(Number((e.target as HTMLInputElement).value))}
        />
        {value !== null && (
          <button type="button" className="pill small ghost" onClick={() => onChange(null)} aria-label={`Clear ${label}`}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

export function LogMatchSheet({ editing, onClose }: { editing?: Match; onClose: () => void }) {
  const toast = useToast();
  const matches = useMatches();
  const last = useMemo(() => (matches ? sortChrono(active(matches)).at(-1) : undefined), [matches]);
  const partners = useMemo(
    () => [...new Set(active(matches ?? []).map((m) => m.partner).filter((p): p is string => !!p))].sort(),
    [matches],
  );

  const [form, setForm] = useState<MatchInput>(() =>
    editing
      ? { ...editing }
      : { date: todayISO(), setsPlayed: 3, setsWon: 2, hours: 1.5, opponentRating: null, performanceRating: null },
  );
  const [touchedDefaults, setTouched] = useState(false);
  // Use the last match's sets/hours as defaults once they load (fewest taps). Ratings are never defaulted.
  if (!editing && !touchedDefaults && last) {
    setTouched(true);
    setForm((f) => ({ ...f, setsPlayed: last.setsPlayed, hours: last.hours, setsWon: Math.min(f.setsWon, last.setsPlayed) }));
  }
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof MatchInput>(k: K, v: MatchInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const result = matchResult(form);
  const lost = form.setsPlayed - form.setsWon;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateMatch(form);
    if (errs.length) return setErrors(errs);
    setSaving(true);
    try {
      if (editing) await updateMatch(db(), editing.id, form);
      else await addMatch(db(), form);
      toast({ text: editing ? 'Match updated' : `Match logged: ${form.setsWon}–${lost} ${RESULT_LABEL[result]}` });
      onClose();
    } catch (err) {
      setErrors(err instanceof ValidationError ? err.errors : [String(err)]);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet title={editing ? 'Edit match' : 'Log match'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="score-preview" aria-live="polite">
          {form.setsWon}–{lost} <span className={result}>({RESULT_LABEL[result]})</span>
        </div>
        <div className="grid2">
          <Stepper
            label="Sets played"
            value={form.setsPlayed}
            min={1}
            max={9}
            onChange={(v) => setForm((f) => ({ ...f, setsPlayed: v, setsWon: Math.min(f.setsWon, v) }))}
          />
          <Stepper label="Sets won" value={form.setsWon} min={0} max={form.setsPlayed} onChange={(v) => set('setsWon', v)} />
        </div>
        <div className="grid2">
          <Stepper label="Hours" value={form.hours} min={0.25} max={8} step={0.25} onChange={(v) => set('hours', v)} format={(v) => v.toFixed(2)} />
          <div className="field">
            <label htmlFor="date">Date</label>
            <input id="date" type="date" value={form.date} max={todayISO()} onChange={(e) => set('date', e.target.value)} required />
          </div>
        </div>
        <RatingSlider label="Opponent rating" value={form.opponentRating} step={0.5} onChange={(v) => set('opponentRating', v)} />
        <RatingSlider label="My performance" value={form.performanceRating} step={1} onChange={(v) => set('performanceRating', v)} />
        <div className="field">
          <label htmlFor="partner">Partner (optional)</label>
          <input id="partner" type="text" list="partners" autoComplete="off" value={form.partner ?? ''} onChange={(e) => set('partner', e.target.value)} />
          <datalist id="partners">
            {partners.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </div>
        <div className="field">
          <label htmlFor="notes">Notes (optional)</label>
          <textarea id="notes" value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </div>
        {errors.length > 0 && (
          <ul className="errors" role="alert">
            {errors.map((er) => (
              <li key={er}>{er}</li>
            ))}
          </ul>
        )}
        <button className="pill primary" type="submit" disabled={saving} style={{ width: '100%' }}>
          {editing ? 'Save changes' : 'Save match'}
        </button>
      </form>
    </Sheet>
  );
}
