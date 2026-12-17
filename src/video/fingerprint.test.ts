import { videoFingerprint } from './fingerprint';

const bytes = (n: number) => { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = (i * 7 + 3) % 251; return a; };

// Expected values computed with pipeline/courtlog_video/video.py fingerprint() on the same bytes.
describe('videoFingerprint matches the Python pipeline', () => {
  it.each([
    [1000, '7cf2c7dadd5077f54eb0a1a5fe505a66'],
    [5 * (1 << 20) + 123, '400018bbb8657b593534480f1ea4b625'],
    [9 * (1 << 20) + 7, 'daa83ce6c6e16f723959450e459a86f3'],
  ])('size %i', async (n, expected) => {
    expect(await videoFingerprint(new Blob([bytes(n)]))).toBe(expected);
  });
});
