import { RESULT_LABEL } from '../../domain/match';
import type { Record3 } from '../../domain/stats';
import type { Result } from '../../domain/types';
import { RESULT_COLOR } from '../theme';

export const ResultBadge = ({ result }: { result: Result }) => (
  <span className={`badge ${result}`} aria-label={RESULT_LABEL[result]} title={RESULT_LABEL[result]}>{result}</span>
);

/** Blue wins, light grey draws, red losses. */
export function StackedBar({ r }: { r: Record3 }) {
  if (!r.matches) return <div className="stack" />;
  const w = (n: number) => `${(n / r.matches) * 100}%`;
  return (
    <div className="stack" role="img" aria-label={`${r.wins} wins, ${r.draws} draws, ${r.losses} losses`}>
      <div style={{ width: w(r.wins), background: RESULT_COLOR.W }} />
      <div style={{ width: w(r.draws), background: RESULT_COLOR.D }} />
      <div style={{ width: w(r.losses), background: RESULT_COLOR.L }} />
    </div>
  );
}

/** "3W (50%) 1D (17%) 2L (33%)" */
export function recordBreakdown(r: Record3): string {
  const p = (n: number) => (r.matches ? Math.round((n / r.matches) * 100) : 0);
  return `${r.wins}W (${p(r.wins)}%) ${r.draws}D (${p(r.draws)}%) ${r.losses}L (${p(r.losses)}%)`;
}

/** "W–L", or "W–D–L" when there are draws. */
export const recordText = (r: Record3) => (r.draws ? `${r.wins}–${r.draws}–${r.losses}` : `${r.wins}–${r.losses}`);
export const recordKey = (r: Record3) => (r.draws ? 'W–D–L' : 'W–L');

export function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="stat">
      <div className="v">{value}</div>
      <div className="l">{label}</div>
    </div>
  );
}

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const hoursText = (h: number) => `${Number(h.toFixed(2))}h`;
export const ratingText = (r: number | null) => (r === null ? '—' : String(r));
