/** Renders a square PNG stats card on a canvas and shares or downloads it. */
import { caloriesFor } from '../domain/calories';
import { formatUk } from '../domain/dates';
import { avgOpponent, avgPersonal, fmt, longestStreak, pct, record, setTotals, totalHours } from '../domain/stats';
import type { Match } from '../domain/types';
import { downloadBlob } from './download';
import { C, FONT } from './theme';

export async function renderShareCard(matches: Match[], weightKg: number | null, today: string, size = 1080): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  await document.fonts?.ready;
  const u = size / 1080;
  const rec = record(matches);
  const sets = setTotals(matches);

  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, C.navy);
  g.addColorStop(0.7, '#002f66');
  g.addColorStop(1, C.primary);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // court lines
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 6 * u;
  ctx.strokeRect(60 * u, 60 * u, size - 120 * u, size - 120 * u);
  ctx.beginPath();
  ctx.moveTo(size / 2, 60 * u);
  ctx.lineTo(size / 2, size - 60 * u);
  ctx.stroke();

  const text = (s: string, x: number, y: number, font: string, color = '#fff', align: CanvasTextAlign = 'left') => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
  };
  const L = 100 * u;
  text('PADEL PERFORMANCE', L, 160 * u, `800 ${56 * u}px ${FONT.display}`);
  text(`as of ${formatUk(today)}`, L, 205 * u, `400 ${26 * u}px ${FONT.mono}`, 'rgba(255,255,255,0.7)');

  text('SET WIN %', L, 300 * u, `700 ${26 * u}px ${FONT.mono}`, 'rgba(255,255,255,0.7)');
  text(pct(sets.winPct), L - 6 * u, 470 * u, `900 ${200 * u}px ${FONT.display}`);

  const recordStr = rec.draws ? `${rec.wins}–${rec.draws}–${rec.losses}` : `${rec.wins}–${rec.losses}`;
  text(rec.draws ? 'W–D–L' : 'W–L', size - L, 300 * u, `700 ${26 * u}px ${FONT.mono}`, 'rgba(255,255,255,0.7)', 'right');
  text(recordStr, size - L, 400 * u, `800 ${96 * u}px ${FONT.display}`, '#fff', 'right');
  text(`${pct(rec.winRate)} match wins`, size - L, 450 * u, `600 ${30 * u}px ${FONT.body}`, 'rgba(255,255,255,0.85)', 'right');

  const cells: [string, string][] = [
    [fmt(totalHours(matches), 1), 'Hours'],
    [String(rec.matches), 'Matches'],
    [fmt(avgPersonal(matches)), 'Avg me'],
    [fmt(avgOpponent(matches)), 'Avg opponent'],
    [String(longestStreak(matches, 'W')), 'Best win streak'],
  ];
  if (weightKg) cells.push([Math.round(matches.reduce((a, m) => a + caloriesFor(m, weightKg), 0)).toLocaleString('en-GB'), 'kcal (est.)']);
  else cells.push([`${sets.won}–${sets.lost}`, 'Sets won–lost']);

  const cw = (size - 2 * L - 40 * u) / 3;
  const ch = 190 * u;
  cells.forEach(([v, l], i) => {
    const x = L + (i % 3) * (cw + 20 * u);
    const y = 540 * u + Math.floor(i / 3) * (ch + 20 * u);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    roundRect(ctx, x, y, cw, ch, 22 * u);
    ctx.fill();
    text(v, x + 26 * u, y + 105 * u, `800 ${72 * u}px ${FONT.display}`);
    text(l.toUpperCase(), x + 26 * u, y + 150 * u, `700 ${22 * u}px ${FONT.mono}`, 'rgba(255,255,255,0.7)');
  });

  // result strip of the last 20 matches
  const last = [...matches].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)).slice(-20);
  const bw = (size - 2 * L) / 20;
  last.forEach((m, i) => {
    const lost = m.setsPlayed - m.setsWon;
    ctx.fillStyle = m.setsWon > lost ? C.win : m.setsWon < lost ? C.loss : C.draw;
    roundRect(ctx, L + i * bw + 3 * u, 970 * u, bw - 6 * u, 26 * u, 6 * u);
    ctx.fill();
  });

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create image'))), 'image/png'));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Web Share with the image where supported, otherwise a download. */
export async function shareStats(matches: Match[], weightKg: number | null, today: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await renderShareCard(matches, weightKg, today);
  const name = `padel-performance-${today}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My padel stats' });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(name, blob);
  return 'downloaded';
}
