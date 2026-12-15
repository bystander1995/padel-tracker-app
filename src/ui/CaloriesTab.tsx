import { useState } from 'react';
import { currentMonthCalories, LB_PER_KG, weeklyCalories } from '../domain/calories';
import { formatDate, formatMonth, monthKey, todayISO } from '../domain/dates';
import { fmtHours } from '../domain/stats';
import type { Match, WeightUnit } from '../domain/types';
import { setProfile, setSettings } from '../data/repo';
import { Card, Stat, useToast } from './components';
import { WeeklyBars } from './charts';
import { db, useProfile, useSettings } from './hooks';

const kcal = (n: number) => Math.round(n).toLocaleString('en-GB');

export function WeightForm({ compact = false }: { compact?: boolean }) {
  const profile = useProfile();
  const settings = useSettings();
  const toast = useToast();
  const unit = settings.weightUnit;
  const [draft, setDraft] = useState('');
  const shown = profile.weightKg === null ? null : unit === 'kg' ? profile.weightKg : profile.weightKg * LB_PER_KG;
  const setUnit = (u: WeightUnit) => void setSettings(db(), { weightUnit: u });
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const n = Number(draft);
        if (!(n > 0)) return;
        const kg = unit === 'kg' ? n : n / LB_PER_KG;
        if (kg < 25 || kg > 300) return toast({ text: 'That weight looks off — check the unit' });
        await setProfile(db(), { weightKg: Math.round(kg * 10) / 10 });
        setDraft('');
        toast({ text: 'Weight saved' });
      }}
    >
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="seg" role="group" aria-label="Weight unit">
          {(['kg', 'lb'] as const).map((u) => (
            <button type="button" key={u} aria-pressed={unit === u} onClick={() => setUnit(u)}>{u}</button>
          ))}
        </span>
        {!compact && shown !== null && <span className="mono small muted">Current: {shown.toFixed(1)} {unit}</span>}
      </div>
      <div className="row">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step={0.1}
          aria-label={`Weight in ${unit}`}
          placeholder={shown !== null ? shown.toFixed(1) : `Weight in ${unit}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          style={{ flex: 1, width: 'auto' }}
        />
        <button className="pill primary" type="submit">{profile.weightKg === null ? 'Add' : 'Update'}</button>
      </div>
    </form>
  );
}

export function CaloriesTab({ matches }: { matches: Match[] }) {
  const { weightKg } = useProfile();
  const { weightUnit } = useSettings();
  if (weightKg === null) {
    return (
      <div className="stack">
        <Card title="Add your weight">
          <p>Calories burned depend on body weight. Add yours once to see estimates — you can change it any time.</p>
          <WeightForm compact />
        </Card>
      </div>
    );
  }
  const today = todayISO();
  const month = currentMonthCalories(matches, weightKg, today);
  const weeks = weeklyCalories(matches, weightKg, 12, today);
  return (
    <div className="stack">
      <section className="card hero">
        <div className="stat">
          <span className="label">{formatMonth(monthKey(today))} · estimate</span>
          <span className="value" style={{ fontSize: '3.6rem' }}>≈ {kcal(month.total)} <small style={{ fontSize: '1.4rem' }}>kcal</small></span>
          <span className="sub">{month.matches} matches · {fmtHours(month.hours)}</span>
        </div>
        <div className="hero-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Stat label="On pace for" value={month.onPaceFor === null ? '—' : `≈ ${kcal(month.onPaceFor)}`} sub="kcal this month" />
          <Stat label="Weight" value={weightUnit === 'kg' ? `${weightKg} kg` : `${(weightKg * LB_PER_KG).toFixed(0)} lb`} />
        </div>
      </section>
      <Card title="Last 12 weeks" extra={<span className="chip">estimate</span>}>
        <WeeklyBars data={weeks} />
        <table className="data" style={{ marginTop: 12 }}>
          <thead>
            <tr><th>Week of</th><th className="num">Matches</th><th className="num">Hours</th><th className="num">kcal ≈</th></tr>
          </thead>
          <tbody>
            {[...weeks].reverse().map((w) => (
              <tr key={w.weekStart}>
                <td>{formatDate(w.weekStart)}</td>
                <td className="num">{w.matches}</td>
                <td className="num">{w.hours ? fmtHours(w.hours) : '—'}</td>
                <td className="num">{w.calories ? kcal(w.calories) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="How it's estimated">
        <p className="small muted">
          Intensity (MET) is inferred from opponent rating: 5 at rating 1 rising to 8 at rating 10, or 6 when the opponent isn't rated.
          Calories ≈ MET × 3.5 × weight (kg) ÷ 200 × minutes played. These are rough estimates, not measurements.
        </p>
        <WeightForm />
      </Card>
    </div>
  );
}
