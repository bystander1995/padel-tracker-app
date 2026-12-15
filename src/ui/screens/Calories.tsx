import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { kgToLb, monthCalories, weeklyCalories } from '../../domain/calories';
import { formatMonth, formatUk, monthKey } from '../../domain/dates';
import { useApp } from '../AppContext';
import { prefersReducedMotion, Stat } from '../components/bits';
import { WeightForm } from '../components/WeightForm';
import { C } from '../theme';

const kcal = (n: number) => Math.round(n).toLocaleString('en-GB');

export function Calories() {
  const { matches, profile, settings, store } = useApp();
  const [editing, setEditing] = useState(false);
  const today = store.today();
  const w = profile?.weightKg ?? null;
  const month = useMemo(() => (w ? monthCalories(matches, w, today) : null), [matches, w, today]);
  const weeks = useMemo(() => (w ? weeklyCalories(matches, w, today, 12) : []), [matches, w, today]);

  if (w === null || editing) {
    return (
      <section className="card">
        <h2>{w === null ? 'Add your weight' : 'Update weight'}</h2>
        <p>Calories are estimated from your weight, how long you played and how strong your opponents were. Enter it once; you can change it any time.</p>
        <WeightForm onDone={() => setEditing(false)} />
      </section>
    );
  }
  const shownWeight = settings?.weightUnit === 'lb' ? `${Math.round(kgToLb(w))} lb` : `${w} kg`;

  return (
    <>
      <section className="card" aria-labelledby="cm-h">
        <h2 id="cm-h">{formatMonth(monthKey(today))}</h2>
        <div className="stat-grid">
          <Stat value={kcal(month!.total)} label="kcal so far (est.)" />
          <Stat value={kcal(month!.onPace)} label="On pace for (est.)" />
          <Stat value={String(month!.matches)} label="Matches" />
        </div>
        <p className="estimate">All figures are estimates (MET method, intensity from opponent rating). Weight: {shownWeight}{' '}
          <button className="btn ghost small" onClick={() => setEditing(true)}>Change</button>
        </p>
      </section>

      <section className="card" aria-labelledby="cw-h">
        <h2 id="cw-h">Last 12 weeks</h2>
        <div className="chart" role="img" aria-label="Bar chart of estimated calories per week for the last 12 weeks">
          <ResponsiveContainer>
            <BarChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
              <CartesianGrid stroke={C.border} vertical={false} />
              <XAxis dataKey="weekStart" tickFormatter={(d: string) => formatUk(d).slice(0, 5)} tick={{ fontSize: 11, fill: C.muted }} minTickGap={8} />
              <YAxis tick={{ fontSize: 11, fill: C.muted }} />
              <Tooltip formatter={(v) => [`${kcal(Number(v))} kcal (est.)`, 'Calories']} labelFormatter={(d) => `Week of ${formatUk(String(d))}`} />
              <Bar dataKey="calories" fill={C.primary} radius={[6, 6, 0, 0]} isAnimationActive={!prefersReducedMotion()} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <table className="simple" style={{ marginTop: 10 }}>
          <thead><tr><th>Week of (Mon)</th><th className="num">Matches</th><th className="num">Hours</th><th className="num">kcal (est.)</th></tr></thead>
          <tbody>
            {[...weeks].reverse().map((wk) => (
              <tr key={wk.weekStart}>
                <td>{formatUk(wk.weekStart)}</td>
                <td className="num">{wk.matches}</td>
                <td className="num">{Number(wk.hours.toFixed(2))}</td>
                <td className="num">{kcal(wk.calories)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
