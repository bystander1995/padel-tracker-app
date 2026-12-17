"""Shirt-colour signature for telling players apart."""
from __future__ import annotations

import cv2
import numpy as np

H_BINS, S_BINS = 12, 4
DIM = H_BINS * S_BINS + 2  # + "very dark" and "very light" bins for black / white kit

# COCO keypoint indices
L_SHOULDER, R_SHOULDER, L_HIP, R_HIP, L_ANKLE, R_ANKLE = 5, 6, 11, 12, 15, 16


def torso_box(box: np.ndarray, kpts: np.ndarray | None, kscore: np.ndarray | None, thr: float = 0.3) -> tuple[int, int, int, int]:
    x1, y1, x2, y2 = box
    if kpts is not None and kscore is not None:
        idx = [L_SHOULDER, R_SHOULDER, L_HIP, R_HIP]
        if (kscore[idx] > thr).all():
            p = kpts[idx]
            return int(p[:, 0].min()), int(p[:, 1].min()), int(p[:, 0].max()), int(p[:, 1].max())
    h, w = y2 - y1, x2 - x1
    return int(x1 + 0.25 * w), int(y1 + 0.2 * h), int(x2 - 0.25 * w), int(y1 + 0.55 * h)


def signature(frame_bgr: np.ndarray, box, kpts=None, kscore=None) -> np.ndarray:
    """L1-normalised hue/saturation histogram of the torso, plus dark and light bins."""
    H, W = frame_bgr.shape[:2]
    x1, y1, x2, y2 = torso_box(np.asarray(box, float), kpts, kscore)
    x1, x2 = max(0, min(x1, W - 1)), max(0, min(x2, W))
    y1, y2 = max(0, min(y1, H - 1)), max(0, min(y2, H))
    if x2 - x1 < 2 or y2 - y1 < 2:
        return np.full(DIM, 1.0 / DIM)
    hsv = cv2.cvtColor(frame_bgr[y1:y2, x1:x2], cv2.COLOR_BGR2HSV).reshape(-1, 3).astype(float)
    h, s, v = hsv[:, 0], hsv[:, 1], hsv[:, 2]
    dark = v < 50
    light = (s < 40) & (v > 190)
    col = ~dark & ~light
    hist, _, _ = np.histogram2d(h[col], s[col], bins=[H_BINS, S_BINS], range=[[0, 180], [0, 256]])
    out = np.concatenate([hist.ravel(), [dark.sum(), light.sum()]])
    return out / max(out.sum(), 1.0)


def foot_point(box, kpts=None, kscore=None, thr: float = 0.3) -> tuple[float, float]:
    """Pixel where the player touches the ground: mid-ankle if visible, else bottom-centre of the box."""
    if kpts is not None and kscore is not None:
        ok = [i for i in (L_ANKLE, R_ANKLE) if kscore[i] > thr]
        if ok:
            p = kpts[ok].mean(axis=0)
            # Ankles sit a few cm above the floor; nudge towards the box bottom.
            return float(p[0]), float(0.8 * p[1] + 0.2 * box[3])
    x1, y1, x2, y2 = box
    return float((x1 + x2) / 2), float(y2)
