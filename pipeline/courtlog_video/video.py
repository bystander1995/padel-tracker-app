"""Reading video files, fingerprints and the per-video analysis folder."""
from __future__ import annotations

import hashlib
import json
import os
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


@dataclass
class VideoInfo:
    path: Path
    fps: float
    frames: int
    width: int
    height: int

    @property
    def duration_s(self) -> float:
        return self.frames / self.fps if self.fps else 0.0


def probe(path: str | Path) -> VideoInfo:
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise FileNotFoundError(f"Can't open video: {path}")
    info = VideoInfo(
        path=Path(path),
        fps=float(cap.get(cv2.CAP_PROP_FPS)) or 30.0,
        frames=int(cap.get(cv2.CAP_PROP_FRAME_COUNT)),
        width=int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
        height=int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
    )
    cap.release()
    return info


def fingerprint(path: str | Path, chunk: int = 4 << 20) -> str:
    """Quick identity for a video: size + SHA-256 of the first and last 4 MB. Never uploaded anywhere."""
    p = Path(path)
    size = p.stat().st_size
    h = hashlib.sha256(str(size).encode())
    with open(p, "rb") as f:
        h.update(f.read(chunk))
        if size > chunk:
            f.seek(max(size - chunk, chunk))
            h.update(f.read(chunk))
    return h.hexdigest()[:32]


def read_frame_at(path: str | Path, t_s: float) -> np.ndarray:
    cap = cv2.VideoCapture(str(path))
    cap.set(cv2.CAP_PROP_POS_MSEC, t_s * 1000.0)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        raise ValueError(f"Couldn't read a frame at {t_s:.1f}s")
    return frame


def analysis_dir(video: str | Path, out: str | Path | None = None) -> Path:
    """Folder for everything we produce about one video. Defaults to '<video name>.courtlog' beside it."""
    v = Path(video)
    d = Path(out) if out else v.with_name(v.stem + ".courtlog")
    (d / "cache").mkdir(parents=True, exist_ok=True)
    return d


def write_json(path: Path, data) -> None:
    """Write atomically (temp file + rename) so a crash never leaves a half-written file."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def read_json(path: Path, default=None):
    if not path.exists():
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def parse_time(s: str | float) -> float:
    """'75', '1:15' or '0:01:15' -> seconds."""
    if isinstance(s, (int, float)):
        return float(s)
    parts = [float(x) for x in str(s).split(":")]
    total = 0.0
    for x in parts:
        total = total * 60 + x
    return total


def fmt_time(s: float) -> str:
    s = max(0, int(round(s)))
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"
