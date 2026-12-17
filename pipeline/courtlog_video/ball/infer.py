"""Run a trained ball model (ONNX) over the rally parts of a video. Needs only ONNX Runtime."""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

import cv2
import numpy as np

from . import INPUT_H, INPUT_W, N_FRAMES


def _peak(hm: np.ndarray, thr: float) -> tuple[float, float, float] | None:
    i = int(np.argmax(hm))
    c = float(hm.flat[i])
    if c < thr:
        return None
    y, x = divmod(i, hm.shape[1])
    return float(x), float(y), c


def track_ball(video: Path, model_path: Path, segments: list[tuple[float, float]], providers: list[str] | None = None,
               thr: float = 0.5) -> np.ndarray:
    """Ball positions in video pixels within the given time segments. Returns (N, 4): t, x, y, conf."""
    import onnxruntime as ort

    sess = ort.InferenceSession(str(model_path), providers=providers or ort.get_available_providers())
    cap = cv2.VideoCapture(str(video))
    W, H = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    sx, sy = W / INPUT_W, H / INPUT_H
    rows = []
    total = sum(b - a for a, b in segments) or 1.0
    done = 0.0
    for a, b in segments:
        cap.set(cv2.CAP_PROP_POS_MSEC, a * 1000)
        buf: deque = deque(maxlen=N_FRAMES)
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0
            if t > b:
                break
            buf.append(cv2.cvtColor(cv2.resize(frame, (INPUT_W, INPUT_H)), cv2.COLOR_BGR2RGB))
            if len(buf) < N_FRAMES:
                continue
            x = (np.concatenate(list(buf), axis=2).astype(np.float32) / 255.0).transpose(2, 0, 1)[None]
            hm = sess.run(None, {"frames": x})[0][0, 0]
            p = _peak(hm, thr)
            if p:
                rows.append((t, p[0] * sx, p[1] * sy, p[2]))
        done += b - a
        sys.stderr.write(f"\rBall tracking: {100 * done / total:5.1f}%")
    sys.stderr.write("\n")
    cap.release()
    return np.array(rows, dtype=float).reshape(-1, 4)


def clean_track(ball: np.ndarray, max_jump_frac: float = 0.08, frame_diag: float = 2203.0) -> np.ndarray:
    """Drop isolated false detections: points that jump far from both neighbours."""
    if len(ball) < 3:
        return ball
    keep = np.ones(len(ball), bool)
    lim = max_jump_frac * frame_diag
    for i in range(1, len(ball) - 1):
        d_prev = np.hypot(*(ball[i, 1:3] - ball[i - 1, 1:3]))
        d_next = np.hypot(*(ball[i, 1:3] - ball[i + 1, 1:3]))
        if d_prev > lim and d_next > lim:
            keep[i] = False
    return ball[keep]


def direction_changes(ball: np.ndarray, min_angle_deg: float = 55.0, min_speed_px: float = 150.0, max_gap_s: float = 0.2) -> np.ndarray:
    """Times where the ball's direction turns sharply (hits, bounces, glass). (N, 3): t, x, y."""
    out = []
    for i in range(1, len(ball) - 1):
        (t0, x0, y0), (t1, x1, y1), (t2, x2, y2) = ball[i - 1, :3], ball[i, :3], ball[i + 1, :3]
        if t1 - t0 > max_gap_s or t2 - t1 > max_gap_s:
            continue
        v1 = np.array([x1 - x0, y1 - y0]) / (t1 - t0)
        v2 = np.array([x2 - x1, y2 - y1]) / (t2 - t1)
        s1, s2 = np.hypot(*v1), np.hypot(*v2)
        if min(s1, s2) < min_speed_px:
            continue
        ang = np.degrees(np.arccos(np.clip(v1 @ v2 / (s1 * s2), -1, 1)))
        if ang >= min_angle_deg:
            out.append((t1, x1, y1))
    # Keep one event per 0.15 s.
    res = []
    for e in out:
        if not res or e[0] - res[-1][0] > 0.15:
            res.append(e)
    return np.array(res, dtype=float).reshape(-1, 3)


def fuse_hits(audio_hits: np.ndarray, turns: np.ndarray, near_player, tol_s: float = 0.15) -> list[float]:
    """Combine audio strikes and ball turns into hit times.

    near_player(t, x, y) -> True when the ball is within reach of a player at that moment. A ball turn
    near a player is a hit even without a sound; a sound with no ball turn is kept (the ball is often hidden);
    a turn far from every player is a bounce or the glass, not a hit.
    """
    hits = [float(h) for h in audio_hits]
    for t, x, y in turns:
        if any(abs(t - h) <= tol_s for h in hits):
            continue
        if near_player(t, x, y):
            hits.append(float(t))
    return sorted(hits)
