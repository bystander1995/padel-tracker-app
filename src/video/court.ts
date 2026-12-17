/**
 * Padel court geometry and homography, matching pipeline/courtlog_video/court.py.
 * Court metres: x 0..10 from the left side wall, y 0..20 from the near (camera) baseline, net at y = 10.
 */
export type Pt = [number, number];
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const COURT_WIDTH = 10;
export const COURT_LENGTH = 20;
export const NET_Y = 10;
const NEAR_SERVICE_Y = 3.05;
const FAR_SERVICE_Y = 16.95;

export const LANDMARKS: Record<string, Pt> = {
  far_left_corner: [0, 20],
  far_right_corner: [10, 20],
  near_left_corner: [0, 0],
  near_right_corner: [10, 0],
  far_service_left: [0, FAR_SERVICE_Y],
  far_service_T: [5, FAR_SERVICE_Y],
  far_service_right: [10, FAR_SERVICE_Y],
  net_left: [0, NET_Y],
  net_centre: [5, NET_Y],
  net_right: [10, NET_Y],
  near_service_left: [0, NEAR_SERVICE_Y],
  near_service_T: [5, NEAR_SERVICE_Y],
  near_service_right: [10, NEAR_SERVICE_Y],
};

export const LANDMARK_LABELS: Record<string, string> = {
  far_left_corner: 'Far baseline, left corner',
  far_right_corner: 'Far baseline, right corner',
  near_left_corner: 'Near baseline, left corner',
  near_right_corner: 'Near baseline, right corner',
  far_service_left: 'Far service line, left end',
  far_service_T: 'Far service line, centre T',
  far_service_right: 'Far service line, right end',
  net_left: 'Net, left end (on the ground)',
  net_centre: 'Net, centre (on the ground)',
  net_right: 'Net, right end (on the ground)',
  near_service_left: 'Near service line, left end',
  near_service_T: 'Near service line, centre T',
  near_service_right: 'Near service line, right end',
};

export const COURT_LINES: [Pt, Pt][] = [
  [[0, 0], [10, 0]],
  [[0, 20], [10, 20]],
  [[0, 0], [0, 20]],
  [[10, 0], [10, 20]],
  [[0, NET_Y], [10, NET_Y]],
  [[0, NEAR_SERVICE_Y], [10, NEAR_SERVICE_Y]],
  [[0, FAR_SERVICE_Y], [10, FAR_SERVICE_Y]],
  [[5, NEAR_SERVICE_Y], [5, FAR_SERVICE_Y]],
];

export function applyH(h: Mat3, [x, y]: Pt): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

function normaliser(pts: Pt[]): Mat3 {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const d = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length;
  const k = d > 0 ? Math.SQRT2 / d : 1;
  return [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1];
}

function mul(a: Mat3, b: Mat3): Mat3 {
  const r: number[] = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) sum += a[i * 3 + k]! * b[k * 3 + j]!;
      r.push(sum);
    }
  }
  return r as Mat3;
}

export function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error('Matrix is not invertible.');
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det) as Mat3;
}

/** Solve the n x n system M x = v (M row-major, flat) by Gaussian elimination with partial pivoting. */
function solve(M: Float64Array, v: Float64Array, n: number): Float64Array {
  const w = n + 1;
  const A = new Float64Array(n * w);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i * w + j] = M[i * n + j]!;
    A[i * w + n] = v[i]!;
  }
  const at = (r: number, c: number) => A[r * w + c]!;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(at(r, c)) > Math.abs(at(p, c))) p = r;
    if (Math.abs(at(p, c)) < 1e-10) throw new Error('Points are degenerate (three or more on one line?).');
    for (let k = 0; k < w; k++) { const t = at(c, k); A[c * w + k] = at(p, k); A[p * w + k] = t; }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = at(r, c) / at(c, c);
      for (let k = c; k < w; k++) A[r * w + k] = at(r, k) - f * at(c, k);
    }
  }
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = at(i, n) / at(i, i);
  return x;
}

/** Least-squares homography from >= 4 point pairs (src -> dst), with Hartley normalisation. */
export function fitHomography(src: Pt[], dst: Pt[]): Mat3 {
  if (src.length !== dst.length) throw new Error('Point lists differ in length.');
  if (src.length < 4) throw new Error('At least 4 points are needed.');
  const ts = normaliser(src), td = normaliser(dst);
  // Unknowns h0..h7 with h8 = 1; accumulate the normal equations of the 2N x 8 system.
  const AtA = new Float64Array(64);
  const Atb = new Float64Array(8);
  const add = (r: number[], rhs: number) => {
    for (let j = 0; j < 8; j++) {
      Atb[j] = Atb[j]! + r[j]! * rhs;
      for (let k = 0; k < 8; k++) AtA[j * 8 + k] = AtA[j * 8 + k]! + r[j]! * r[k]!;
    }
  };
  src.forEach((sp, i) => {
    const [x, y] = applyH(ts, sp);
    const [u, v] = applyH(td, dst[i]!);
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  });
  const hn = [...solve(AtA, Atb, 8), 1] as Mat3;
  const h = mul(mul(invert(td), hn), ts);
  return h.map((val) => val / h[8]) as Mat3;
}

export interface CourtCalibration {
  /** pixels -> metres */
  toCourt: Mat3;
  /** metres -> pixels */
  toPixels: Mat3;
  errorPx: number;
}

export function calibrate(points: Record<string, Pt>): CourtCalibration {
  const names = Object.keys(points).filter((n) => n in LANDMARKS);
  const px = names.map((n) => points[n]!);
  const m = names.map((n) => LANDMARKS[n]!);
  const toCourt = fitHomography(px, m);
  const toPixels = invert(toCourt);
  let total = 0;
  m.forEach((court, i) => {
    const q = applyH(toPixels, court);
    const p = px[i]!;
    total += Math.hypot(q[0] - p[0], q[1] - p[1]);
  });
  const errorPx = total / names.length;
  return { toCourt, toPixels, errorPx };
}

export interface CalibrationFile {
  app: 'court-log-video-calibration';
  version: 1;
  createdAt: string;
  video: { fileName: string; durationSeconds: number; width: number; height: number; size: number };
  frameTimeSeconds: number;
  points: Record<string, Pt>;
  reprojectionErrorPx: number;
}

/** File name the pipeline looks for next to the video: "<video name>.calibration.json". */
export function calibrationFileName(videoName: string): string {
  return videoName.replace(/\.[^.]+$/, '') + '.calibration.json';
}
