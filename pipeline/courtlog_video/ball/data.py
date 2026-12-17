"""Training data for the ball model.

Supported label sources:
* PadelTracker100 (CC BY 4.0, Zenodo 14653706): a folder of frame_XXXXXX.PNG images plus the
  COCO-style ball JSON (one 'ball' bbox per labelled frame).
* Your own labels: a CSV with columns frame,x,y,visible (frame = image file name in the same folder).
Nothing here downloads anything; point it at files you already have (e.g. in Google Drive).
"""
from __future__ import annotations

import csv
import json
import random
from pathlib import Path

import cv2
import numpy as np

from . import INPUT_H, INPUT_W, N_FRAMES


def load_padeltracker_ball_json(path: Path) -> dict[str, tuple[float, float] | None]:
    """file_name -> ball centre (pixels) or None when not visible."""
    d = json.loads(Path(path).read_text())
    cats = {c["id"]: c["name"] for c in d.get("categories", [])}
    names = {im["id"]: im["file_name"] for im in d["images"]}
    out: dict[str, tuple[float, float] | None] = {n: None for n in names.values()}
    for a in d.get("annotations", []):
        if cats.get(a.get("category_id"), "ball") != "ball":
            continue
        b = a.get("bbox")
        if b and len(b) == 4 and all(v is not None for v in b):
            out[names[a["image_id"]]] = (b[0] + b[2] / 2, b[1] + b[3] / 2)
    return out


def load_csv_labels(path: Path) -> dict[str, tuple[float, float] | None]:
    out = {}
    with open(path, newline="") as f:
        for r in csv.DictReader(f):
            vis = str(r.get("visible", "1")).strip() not in ("0", "", "false", "False")
            out[r["frame"]] = (float(r["x"]), float(r["y"])) if vis and r.get("x") else None
    return out


def heatmap_target(xy: tuple[float, float] | None, w: int = INPUT_W, h: int = INPUT_H, sigma: float = 2.5) -> np.ndarray:
    if xy is None:
        return np.zeros((h, w), np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    return np.exp(-((xx - xy[0]) ** 2 + (yy - xy[1]) ** 2) / (2 * sigma**2)).astype(np.float32)


class BallFrames:
    """Samples of (3 stacked frames, target heatmap) from a folder of sequentially numbered frames."""

    def __init__(self, frames_dir: Path, labels: dict[str, tuple[float, float] | None], augment: bool = False):
        self.dir = Path(frames_dir)
        self.names = sorted(n for n in labels if (self.dir / n).exists())
        self.labels = labels
        self.augment = augment

    def __len__(self) -> int:
        return max(0, len(self.names) - (N_FRAMES - 1))

    def _img(self, name: str) -> tuple[np.ndarray, float, float]:
        im = cv2.imread(str(self.dir / name))
        sx, sy = INPUT_W / im.shape[1], INPUT_H / im.shape[0]
        return cv2.cvtColor(cv2.resize(im, (INPUT_W, INPUT_H)), cv2.COLOR_BGR2RGB), sx, sy

    def __getitem__(self, i: int):
        names = self.names[i : i + N_FRAMES]
        imgs, sx, sy = [], 1.0, 1.0
        for n in names:
            im, sx, sy = self._img(n)
            imgs.append(im)
        x = np.concatenate(imgs, axis=2).astype(np.float32) / 255.0  # H, W, 9
        lab = self.labels[names[-1]]
        xy = None if lab is None else (lab[0] * sx, lab[1] * sy)
        if self.augment and random.random() < 0.5:
            x = x[:, ::-1].copy()
            if xy is not None:
                xy = (INPUT_W - 1 - xy[0], xy[1])
        if self.augment:
            x = np.clip(x * random.uniform(0.8, 1.2) + random.uniform(-0.05, 0.05), 0, 1)
        return np.transpose(x, (2, 0, 1)), heatmap_target(xy)[None], np.float32(xy is not None)
