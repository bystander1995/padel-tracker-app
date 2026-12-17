import { useEffect, useRef, useState } from 'react';
import { applyH, calibrate, calibrationFileName, COURT_LINES, LANDMARK_LABELS, LANDMARKS, type CalibrationFile, type CourtCalibration, type Pt } from '../../video/court';
import { downloadText } from '../download';

const NAMES = Object.keys(LANDMARKS);

/**
 * Pick a match video on this device, freeze one frame, tap the court points.
 * Produces "<video>.calibration.json" to save next to the video in Google Drive.
 * The video itself is only read locally here; it is never stored in the app or sent anywhere.
 */
export function CalibrateVideo() {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ w: number; h: number; dur: number } | null>(null);
  const [time, setTime] = useState(10);
  const [frozen, setFrozen] = useState(false);
  const [points, setPoints] = useState<Record<string, Pt>>({});
  const [step, setStep] = useState(0);
  const [last, setLast] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  let cal: CourtCalibration | null = null;
  let calError: string | null = null;
  if (Object.keys(points).length >= 4) {
    try { cal = calibrate(points); } catch (e) { calError = (e as Error).message; }
  }

  // Redraw frame, points and (when fitted) the court lines.
  useEffect(() => {
    const c = canvasRef.current, f = frameRef.current;
    if (!c || !f || !frozen) return;
    const g = c.getContext('2d')!;
    g.drawImage(f, 0, 0);
    const r = Math.max(4, c.width / 220);
    if (cal) {
      g.strokeStyle = '#FFCD00';
      g.lineWidth = Math.max(1.5, c.width / 900);
      for (const [a, b] of COURT_LINES) {
        g.beginPath();
        for (let k = 0; k <= 30; k++) {
          const p = applyH(cal.toPixels, [a[0] + (b[0] - a[0]) * k / 30, a[1] + (b[1] - a[1]) * k / 30]);
          if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]);
        }
        g.stroke();
      }
    }
    for (const [n, [x, y]] of Object.entries(points)) {
      g.strokeStyle = n === last ? '#00FF66' : '#FF2D2D';
      g.lineWidth = Math.max(2, c.width / 600);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    }
    // Magnifier around the last tap so you can check and nudge it.
    const l = loupeRef.current;
    if (l && last && points[last]) {
      const [x, y] = points[last];
      const lg = l.getContext('2d')!;
      const span = Math.max(30, f.width / 40);
      lg.imageSmoothingEnabled = false;
      lg.clearRect(0, 0, l.width, l.height);
      lg.drawImage(f, x - span, y - span, span * 2, span * 2, 0, 0, l.width, l.height);
      lg.strokeStyle = '#00FF66'; lg.lineWidth = 1;
      lg.beginPath(); lg.moveTo(l.width / 2, 0); lg.lineTo(l.width / 2, l.height); lg.moveTo(0, l.height / 2); lg.lineTo(l.width, l.height / 2); lg.stroke();
    }
  });

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (url) URL.revokeObjectURL(url);
    setFile(f); setUrl(URL.createObjectURL(f)); setMeta(null); setFrozen(false); setPoints({}); setStep(0); setLast(null); setMsg(null);
  };

  const freeze = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const f = document.createElement('canvas');
    f.width = v.videoWidth; f.height = v.videoHeight;
    f.getContext('2d')!.drawImage(v, 0, 0);
    frameRef.current = f;
    const c = canvasRef.current!;
    c.width = f.width; c.height = f.height;
    setFrozen(true);
  };

  const tap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (step >= NAMES.length) return;
    const c = e.currentTarget, b = c.getBoundingClientRect();
    const p: Pt = [((e.clientX - b.left) / b.width) * c.width, ((e.clientY - b.top) / b.height) * c.height];
    const n = NAMES[step]!;
    setPoints((ps) => ({ ...ps, [n]: p }));
    setLast(n);
    setStep(step + 1);
  };

  const nudge = (dx: number, dy: number) => {
    if (!last) return;
    setPoints((ps) => { const q = ps[last]; return q ? { ...ps, [last]: [q[0] + dx, q[1] + dy] } : ps; });
  };

  const undo = () => {
    if (!last) return;
    const rest = { ...points };
    delete rest[last];
    setPoints(rest);
    setStep(NAMES.indexOf(last));
    const remaining = Object.keys(rest);
    setLast(remaining[remaining.length - 1] ?? null);
  };

  const save = async () => {
    if (!file || !meta || !cal) return;
    const out: CalibrationFile = {
      app: 'court-log-video-calibration', version: 1, createdAt: new Date().toISOString(),
      video: { fileName: file.name, durationSeconds: meta.dur, width: meta.w, height: meta.h, size: file.size },
      frameTimeSeconds: time, points, reprojectionErrorPx: Math.round(cal.errorPx * 100) / 100,
    };
    const name = calibrationFileName(file.name);
    const text = JSON.stringify(out, null, 2);
    const shareFile = new File([text], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [shareFile] })) {
      try {
        await navigator.share({ files: [shareFile], title: name });
        setMsg(`Shared ${name}. Choose Drive and put it in the CourtLog folder next to the video.`);
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    downloadText(name, text, 'application/json');
    setMsg(`Downloaded ${name}. Put it in Google Drive → CourtLog, next to the video.`);
  };

  return (
    <section className="card" aria-labelledby="cal-h">
      <h2 id="cal-h">Prepare a match video</h2>
      <p className="small muted">Pick the video, choose a clear frame, then tap the court points it asks for. The video stays on this device. Only a small calibration file is saved.</p>
      <label className="btn block">
        {file ? 'Choose a different video' : 'Choose video'}
        <input type="file" accept="video/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      {url && !frozen && (
        <>
          <video ref={videoRef} src={url} muted playsInline preload="auto" style={{ width: '100%', marginTop: 12, borderRadius: 12 }}
            onLoadedMetadata={(e) => { const v = e.currentTarget; setMeta({ w: v.videoWidth, h: v.videoHeight, dur: v.duration }); v.currentTime = Math.min(time, v.duration / 2); }} />
          {meta && (
            <>
              <label className="small">Frame at {Math.floor(time / 60)}:{String(Math.floor(time % 60)).padStart(2, '0')} (pick one with no players covering the lines)
                <input type="range" min={0} max={Math.max(1, meta.dur - 0.1)} step={0.5} value={time} style={{ width: '100%' }}
                  onChange={(e) => { const t = Number(e.target.value); setTime(t); if (videoRef.current) videoRef.current.currentTime = t; }} />
              </label>
              <button className="btn primary block" onClick={freeze}>Use this frame</button>
            </>
          )}
        </>
      )}
      <div style={{ display: frozen ? 'block' : 'none', marginTop: 12 }}>
        <p className="small" aria-live="polite">
          {step < NAMES.length ? <>Tap: <strong>{LANDMARK_LABELS[NAMES[step]!]}</strong> ({Object.keys(points).length} placed, need 4 or more spread out)</> : 'All points asked for.'}
        </p>
        <canvas ref={canvasRef} onPointerDown={tap} style={{ width: '100%', touchAction: 'manipulation', borderRadius: 12 }} />
        {last && (
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 8 }}>
            <canvas ref={loupeRef} width={120} height={120} style={{ border: '2px solid #00234C', borderRadius: 8 }} aria-label="Magnified view of the last point" />
            <div className="btn-row" aria-label="Nudge the last point">
              <button className="btn small" onClick={() => nudge(0, -1)} aria-label="Up">↑</button>
              <button className="btn small" onClick={() => nudge(0, 1)} aria-label="Down">↓</button>
              <button className="btn small" onClick={() => nudge(-1, 0)} aria-label="Left">←</button>
              <button className="btn small" onClick={() => nudge(1, 0)} aria-label="Right">→</button>
            </div>
          </div>
        )}
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn small" disabled={step >= NAMES.length} onClick={() => setStep(step + 1)}>Skip (can't see it)</button>
          <button className="btn small" disabled={!last} onClick={undo}>Undo</button>
          <button className="btn small ghost" onClick={() => { setFrozen(false); setPoints({}); setStep(0); setLast(null); }}>Pick another frame</button>
        </div>
        {calError && <p className="small" style={{ color: 'var(--loss)' }}>{calError}</p>}
        {cal && (
          <>
            <p className="small">Check the yellow lines sit on the court lines. Average error {cal.errorPx.toFixed(1)} px{cal.errorPx > 8 ? ', which is high, so check your taps' : ''}.</p>
            <button className="btn primary block" onClick={() => void save()}>Save calibration file</button>
          </>
        )}
        {msg && <p className="small" role="status">{msg}</p>}
      </div>
    </section>
  );
}
