import { applyH, calibrate, calibrationFileName, fitHomography, LANDMARKS, type Pt } from './court';

const CORNERS: Pt[] = [[0, 0], [10, 0], [10, 20], [0, 20]];
const PIXELS: Pt[] = [[40, 345], [600, 345], [430, 110], [210, 110]];

describe('homography', () => {
  it('maps 4 corners exactly and round-trips other points', () => {
    const h = fitHomography(CORNERS, PIXELS);
    CORNERS.forEach((c, i) => {
      const p = applyH(h, c);
      expect(p[0]).toBeCloseTo(PIXELS[i]![0], 6);
      expect(p[1]).toBeCloseTo(PIXELS[i]![1], 6);
    });
  });

  it('calibrates from clicked landmarks with zero error when consistent', () => {
    const m2p = fitHomography(CORNERS, PIXELS);
    const names = ['far_left_corner', 'far_right_corner', 'near_service_left', 'near_service_right', 'net_centre'];
    const pts = Object.fromEntries(names.map((n) => [n, applyH(m2p, LANDMARKS[n]!)]));
    const cal = calibrate(pts);
    expect(cal.errorPx).toBeLessThan(1e-6);
    const centre = applyH(cal.toCourt, applyH(m2p, [5, 10]));
    expect(centre[0]).toBeCloseTo(5, 6);
    expect(centre[1]).toBeCloseTo(10, 6);
  });

  it('rejects too few or collinear points', () => {
    expect(() => fitHomography(CORNERS.slice(0, 3), PIXELS.slice(0, 3))).toThrow();
    expect(() => fitHomography([[0, 0], [1, 1], [2, 2], [3, 3]], PIXELS)).toThrow();
  });

  it('names the calibration file after the video', () => {
    expect(calibrationFileName('PXL_20261217_093000.mp4')).toBe('PXL_20261217_093000.calibration.json');
  });
});
