import { useState } from 'react';
import { kgToLb, lbToKg } from '../../domain/calories';
import { useApp } from '../AppContext';

export function WeightForm({ onDone }: { onDone?: () => void }) {
  const { profile, settings, run } = useApp();
  const unit = settings?.weightUnit ?? 'kg';
  const kg = profile?.weightKg ?? null;
  const [u, setU] = useState<'kg' | 'lb'>(unit);
  const [val, setVal] = useState(kg === null ? '' : String(Math.round((u === 'kg' ? kg : kgToLb(kg)) * 10) / 10));

  const switchUnit = (next: 'kg' | 'lb') => {
    if (next === u) return;
    const n = Number(val);
    if (val && Number.isFinite(n)) setVal(String(Math.round((next === 'kg' ? lbToKg(n) : kgToLb(n)) * 10) / 10));
    setU(next);
  };

  const save = async () => {
    const n = Number(val);
    if (!val || !Number.isFinite(n)) return;
    await run(async (s) => {
      await s.setWeightKg(u === 'kg' ? n : lbToKg(n));
      await s.updateSettings({ weightUnit: u });
    });
    onDone?.();
  };

  return (
    <form className="btn-row" style={{ alignItems: 'center' }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label className="sr-only" htmlFor="weight">Weight</label>
      <input id="weight" className="input" style={{ maxWidth: 130 }} type="number" inputMode="decimal" step={0.1} min={1} value={val} onChange={(e) => setVal(e.target.value)} placeholder="Weight" />
      <div className="chips" role="group" aria-label="Unit">
        {(['kg', 'lb'] as const).map((x) => (
          <button key={x} type="button" className="chip" aria-pressed={u === x} onClick={() => switchUnit(x)}>{x}</button>
        ))}
      </div>
      <button className="btn small primary" type="submit">Save</button>
    </form>
  );
}
