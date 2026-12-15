export const C = {
  bg: '#EAF2FB',
  card: '#FFFFFF',
  primary: '#0057B8',
  navy: '#00234C',
  text: '#0A1F44',
  muted: '#5B6B85',
  win: '#1E88E5',
  secondary: '#3D7FC4',
  border: '#DCE6F2',
  loss: '#D6274B',
  draw: '#C7D2E0',
} as const;

export const RESULT_COLOR = { W: C.win, D: C.draw, L: C.loss } as const;

export const FONT = {
  display: "'Big Shoulders Display', 'Arial Narrow', sans-serif",
  body: "'Inter', system-ui, sans-serif",
  mono: "'Space Mono', ui-monospace, monospace",
} as const;
