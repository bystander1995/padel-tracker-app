import { useEffect, useRef } from 'react';

/** Own-half heatmap: your baseline at the bottom, the net at the top. rows[0] is the baseline row. */
export function Heatmap({ rows, label }: { rows: number[][]; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !rows.length) return;
    const ny = rows.length, nx = rows[0]!.length, cell = 16;
    c.width = nx * cell; c.height = ny * cell;
    const g = c.getContext('2d')!;
    const max = Math.max(1e-9, ...rows.flat());
    g.fillStyle = '#00234C';
    g.fillRect(0, 0, c.width, c.height);
    rows.forEach((row, r) => row.forEach((v, x) => {
      if (v <= 0) return;
      const k = Math.sqrt(v / max);
      // navy -> Brighton blue -> yellow
      const [R, G, B] = k < 0.5 ? mix([0, 35, 76], [0, 87, 184], k * 2) : mix([0, 87, 184], [255, 205, 0], (k - 0.5) * 2);
      g.fillStyle = `rgb(${R},${G},${B})`;
      g.fillRect(x * cell, (ny - 1 - r) * cell, cell, cell);
    }));
    g.filter = 'none';
    const m = c.width / 10; // px per metre
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 2;
    g.strokeRect(1, 1, c.width - 2, c.height - 2);
    const sy = c.height - 3.05 * m;
    g.beginPath(); g.moveTo(0, sy); g.lineTo(c.width, sy); g.moveTo(c.width / 2, sy); g.lineTo(c.width / 2, 0); g.stroke();
    g.setLineDash([6, 6]); g.strokeStyle = 'rgba(255,255,255,0.5)';
    const ny4 = c.height - 6 * m;
    g.beginPath(); g.moveTo(0, ny4); g.lineTo(c.width, ny4); g.stroke();
    g.setLineDash([]); g.lineWidth = 5; g.strokeStyle = '#fff';
    g.beginPath(); g.moveTo(0, 2); g.lineTo(c.width, 2); g.stroke();
  }, [rows]);
  return (
    <figure style={{ margin: 0 }}>
      <canvas ref={ref} role="img" aria-label={label} style={{ width: '100%', maxWidth: 360, borderRadius: 10, display: 'block', margin: '0 auto' }} />
      <figcaption className="small muted" style={{ textAlign: 'center' }}>Net at the top, your baseline at the bottom. Dashed line = 4 m from the net.</figcaption>
    </figure>
  );
}

function mix(a: number[], b: number[], t: number) {
  return a.map((v, i) => Math.round(v + (b[i]! - v) * t));
}
