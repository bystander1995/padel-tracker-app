import { useEffect, useRef } from 'react';

const COLOURS = ['#0057B8', '#FFFFFF', '#FFCD00', '#FF8C00'];

/** Top-down court with the 4 players. Far baseline at the top, like the camera view. */
export function MiniMap({ positions, names }: { positions: ([number, number] | null)[]; names: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const s = 12, pad = 8;
    c.width = 10 * s + pad * 2; c.height = 20 * s + pad * 2;
    const g = c.getContext('2d')!;
    const P = (x: number, y: number): [number, number] => [pad + x * s, pad + (20 - y) * s];
    g.fillStyle = '#2E6B3A'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    const line = (a: [number, number], b: [number, number]) => { g.beginPath(); g.moveTo(...P(...a)); g.lineTo(...P(...b)); g.stroke(); };
    g.strokeRect(pad, pad, 10 * s, 20 * s);
    line([0, 3.05], [10, 3.05]); line([0, 16.95], [10, 16.95]); line([5, 3.05], [5, 16.95]);
    g.lineWidth = 3; g.strokeStyle = '#222'; line([0, 10], [10, 10]);
    positions.forEach((p, i) => {
      if (!p) return;
      const [x, y] = P(p[0], p[1]);
      g.fillStyle = COLOURS[i]!; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = '10px sans-serif'; g.fillText((names[i] ?? '').replace('Opponent ', 'Opp '), x + 8, y + 3);
    });
  }, [positions, names]);
  return <canvas ref={ref} aria-label="Court mini-map" style={{ width: 120, borderRadius: 8 }} />;
}
