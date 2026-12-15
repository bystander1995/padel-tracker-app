import { caloriesFor } from '../domain/calories';
import { fileDate } from '../domain/dates';
import { active, fmtNum, fmtPct, overview } from '../domain/stats';
import type { Match } from '../domain/types';
import { downloadBlob } from './download';

const C = { navy: '#00234C', blue: '#0057B8', win: '#1E88E5', white: '#FFFFFF', pale: '#A9C3E6', bg: '#EAF2FB' };
const DISPLAY = '"Big Shoulders Display", "Arial Narrow", sans-serif';
const BODY = 'Inter, system-ui, sans-serif';
const MONO = '"Space Mono", monospace';

export async function renderShareCard(matches: Match[], weightKg: number | null): Promise<Blob> {
  await Promise.all(
    [`800 100px ${DISPLAY}`, `600 40px ${BODY}`, `400 30px ${MONO}`].map((f) => document.fonts?.load(f).catch(() => null)),
  );
  const S = 1080;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const g = cv.getContext('2d')!;
  const o = overview(matches);

  const grad = g.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, '#003A7A');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // court lines
  g.strokeStyle = 'rgba(255,255,255,0.07)';
  g.lineWidth = 10;
  g.strokeRect(60, 60, S - 120, S - 120);
  g.beginPath();
  g.moveTo(S / 2, 60);
  g.lineTo(S / 2, S - 60);
  g.stroke();

  g.fillStyle = C.white;
  g.font = `800 64px ${DISPLAY}`;
  g.fillText('PADEL PERFORMANCE', 110, 180);
  g.fillStyle = C.pale;
  g.font = `400 28px ${MONO}`;
  g.fillText(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), 110, 228);

  g.fillStyle = C.pale;
  g.font = `600 30px ${BODY}`;
  g.fillText('SET WIN %', 110, 330);
  g.fillStyle = C.white;
  g.font = `800 260px ${DISPLAY}`;
  g.fillText(o.sets.winPct === null ? '—' : `${Math.round(o.sets.winPct)}%`, 100, 560);

  g.textAlign = 'right';
  g.fillStyle = C.pale;
  g.font = `600 30px ${BODY}`;
  g.fillText(o.record.D ? 'RECORD W–D–L' : 'RECORD W–L', S - 110, 330);
  g.fillStyle = C.white;
  g.font = `800 120px ${DISPLAY}`;
  g.fillText(o.record.D ? `${o.record.W}–${o.record.D}–${o.record.L}` : `${o.record.W}–${o.record.L}`, S - 110, 450);
  g.fillStyle = C.win;
  g.font = `800 56px ${DISPLAY}`;
  g.fillText(`${fmtPct(o.record.winPct)} WINS`, S - 110, 520);
  g.textAlign = 'left';

  const kcal = weightKg ? active(matches).reduce((a, m) => a + caloriesFor(m, weightKg), 0) : null;
  const tiles: [string, string][] = [
    ['MATCHES', String(o.record.total)],
    ['HOURS', fmtNum(o.totalHours, o.totalHours % 1 ? 1 : 0)],
    ['BEST STREAK', `${o.longestWin}W`],
    ['AVG ME', fmtNum(o.avgPersonal)],
    ['AVG OPP', fmtNum(o.avgOpponent)],
    kcal !== null ? ['KCAL ≈', Math.round(kcal).toLocaleString('en-GB')] : ['SETS WON', String(o.sets.won)],
  ];
  const tileW = (S - 220 - 40) / 3;
  tiles.forEach(([label, value], i) => {
    const x = 110 + (i % 3) * (tileW + 20);
    const y = 620 + Math.floor(i / 3) * 170;
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath();
    g.roundRect(x, y, tileW, 150, 22);
    g.fill();
    g.fillStyle = C.pale;
    g.font = `600 24px ${BODY}`;
    g.fillText(label, x + 24, y + 46);
    g.fillStyle = C.white;
    g.font = `800 72px ${DISPLAY}`;
    g.fillText(value, x + 24, y + 122);
  });
  g.fillStyle = C.pale;
  g.font = `400 22px ${MONO}`;
  g.fillText(kcal !== null ? 'Calories are an estimate' : '', 110, S - 80);

  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not render image'))), 'image/png'));
}

/** Uses the Web Share API with the PNG when available, otherwise downloads it. */
export async function shareStats(matches: Match[], weightKg: number | null): Promise<'shared' | 'downloaded'> {
  const blob = await renderShareCard(matches, weightKg);
  const name = `padel-stats-${fileDate()}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My padel stats' });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  downloadBlob(blob, name);
  return 'downloaded';
}
