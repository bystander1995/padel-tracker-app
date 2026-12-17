"""Person detection + pose on sampled frames, cached in chunks so long runs can resume.

Models: YOLOX (person boxes) and RTMPose (17 COCO keypoints) via rtmlib, run with ONNX Runtime.
rtmlib downloads the ONNX files on first use to its local cache; nothing is uploaded.
"""
from __future__ import annotations

import sys
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from . import appearance
from .court import COURT_LENGTH, COURT_WIDTH, Calibration

CHUNK_S = 300  # one cache file per 5 minutes of video
CACHE_VERSION = 1

MODES = {
    # name: (detector, detector input, pose model, pose input)
    "balanced": (
        "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/yolox_m_8xb8-300e_humanart-c2c7a14a.zip",
        (640, 640),
        "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/rtmpose-m_simcc-body7_pt-body7_420e-256x192-e48f03d0_20230504.zip",
        (192, 256),
    ),
    "lightweight": (
        "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/yolox_tiny_8xb8-300e_humanart-6f3252f9.zip",
        (416, 416),
        "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/rtmpose-s_simcc-body7_pt-body7_420e-256x192-acd4a1ef_20230504.zip",
        (192, 256),
    ),
}

PREFERRED_PROVIDERS = ["CUDAExecutionProvider", "DmlExecutionProvider", "CoreMLExecutionProvider", "CPUExecutionProvider"]


def pick_providers(device: str = "auto") -> list[str]:
    import onnxruntime as ort

    avail = ort.get_available_providers()
    if device == "cpu":
        return ["CPUExecutionProvider"]
    want = {"cuda": "CUDAExecutionProvider", "directml": "DmlExecutionProvider", "coreml": "CoreMLExecutionProvider"}.get(device)
    order = [want] if want else PREFERRED_PROVIDERS
    chosen = [p for p in order if p in avail]
    if want and not chosen:
        raise RuntimeError(f"{want} isn't available in this onnxruntime build (have: {avail}).")
    return chosen + (["CPUExecutionProvider"] if "CPUExecutionProvider" not in chosen else [])


class Detector:
    def __init__(self, mode: str = "balanced", device: str = "auto", det_score: float = 0.3):
        import onnxruntime as ort
        from rtmlib import YOLOX, RTMPose

        det_url, det_in, pose_url, pose_in = MODES[mode]
        self.det = YOLOX(det_url, model_input_size=det_in, score_thr=det_score, backend="onnxruntime", device="cpu")
        self.pose = RTMPose(pose_url, model_input_size=pose_in, backend="onnxruntime", device="cpu")
        self.providers = pick_providers(device)
        if self.providers != ["CPUExecutionProvider"]:
            for tool in (self.det, self.pose):
                tool.session = ort.InferenceSession(tool.onnx_model, providers=self.providers)
        self.active = self.det.session.get_providers()[0]

    def __call__(self, image: np.ndarray):
        boxes = self.det(image)
        boxes = np.asarray(boxes, dtype=float).reshape(-1, 4)
        if len(boxes) == 0:
            return boxes, np.zeros((0, 17, 2)), np.zeros((0, 17))
        kpts, scores = self.pose(image, bboxes=boxes.tolist())
        return boxes, np.asarray(kpts, float).reshape(-1, 17, 2), np.asarray(scores, float).reshape(-1, 17)


def court_roi(cal: Calibration, margin_m: float = 1.5, head_room: float = 0.45) -> tuple[int, int, int, int]:
    """Pixel rectangle covering the court plus margin, extended upwards so far players' bodies fit.

    Cropping to this before detection gives small far-court players more pixels.
    """
    W, H = cal.image_size
    m = margin_m
    corners = np.array([[-m, -m], [COURT_WIDTH + m, -m], [COURT_WIDTH + m, COURT_LENGTH + m], [-m, COURT_LENGTH + m]])
    px = cal.to_pixels(corners)
    # Points behind the camera project to garbage; fall back to the full frame then.
    if not np.isfinite(px).all():
        return 0, 0, W, H
    x1, y1 = px.min(axis=0)
    x2, y2 = px.max(axis=0)
    y1 -= head_room * (y2 - y1)
    x1, y1 = max(0, int(x1)), max(0, int(y1))
    x2, y2 = min(W, int(np.ceil(x2))), min(H, int(np.ceil(y2)))
    if x2 - x1 < 64 or y2 - y1 < 64:
        return 0, 0, W, H
    return x1, y1, x2, y2


@dataclass
class Chunk:
    t: np.ndarray  # (S,)
    offsets: np.ndarray  # (S+1,)
    boxes: np.ndarray  # (D, 4)
    kpts: np.ndarray  # (D, 17, 2)
    kscore: np.ndarray  # (D, 17)
    feet_px: np.ndarray  # (D, 2)
    app: np.ndarray  # (D, DIM)

    def save(self, path: Path) -> None:
        tmp = path.with_name(path.stem + ".tmp.npz")
        np.savez_compressed(tmp, **self.__dict__, version=CACHE_VERSION)
        tmp.replace(path)

    @classmethod
    def load(cls, path: Path) -> "Chunk":
        d = np.load(path)
        return cls(**{k: d[k] for k in ("t", "offsets", "boxes", "kpts", "kscore", "feet_px", "app")})


def _progress(done_s: float, total_s: float, started: float, extra: str = "") -> None:
    el = time.time() - started
    frac = done_s / total_s if total_s else 1.0
    eta = el / frac - el if frac > 0 else 0
    bar = "#" * int(30 * frac)
    sys.stderr.write(f"\r[{bar:<30}] {100 * frac:5.1f}%  {done_s / 60:5.1f}/{total_s / 60:.1f} min  ETA {eta / 60:5.1f} min {extra}")
    sys.stderr.flush()


def run_detection(video: Path, cache_dir: Path, cal: Calibration, sample_fps: float = 10.0, mode: str = "balanced",
                  device: str = "auto", start_s: float = 0.0, end_s: float | None = None, detector=None) -> list[Path]:
    """Detect people on every 1/sample_fps seconds of video and cache results in 5-minute chunks.

    Chunks that already exist (same settings) are skipped, so a stopped run carries on where it left off.
    """
    cache_dir.mkdir(parents=True, exist_ok=True)
    cap = cv2.VideoCapture(str(video))
    fps = float(cap.get(cv2.CAP_PROP_FPS)) or 30.0
    n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = n_frames / fps
    end_s = min(end_s if end_s is not None else duration, duration)
    roi = court_roi(cal)
    tag = f"{mode}_{sample_fps:g}fps"
    first, last = int(start_s // CHUNK_S), int(max(end_s - 1e-6, start_s) // CHUNK_S)
    paths = [cache_dir / f"det_{tag}_{c:04d}.npz" for c in range(first, last + 1)]
    todo = [c for c, p in zip(range(first, last + 1), paths) if not p.exists()]
    # A partial range (e.g. a test clip) gets its own file names so it never masks a full chunk.
    if start_s % CHUNK_S or (end_s < duration and end_s % CHUNK_S):
        paths = [cache_dir / f"det_{tag}_{start_s:.0f}-{end_s:.0f}s.npz"]
        todo = [] if paths[0].exists() else [-1]
    if not todo:
        return paths
    det = detector or Detector(mode, device)
    sys.stderr.write(f"Detecting players with {getattr(det, 'active', 'custom detector')} (court area {roi})\n")
    step = 1.0 / sample_fps
    started = time.time()

    def process(c0: float, c1: float, out: Path) -> None:
        cap.set(cv2.CAP_PROP_POS_MSEC, c0 * 1000)
        ts, offs, B, K, KS, F, A = [], [0], [], [], [], [], []
        next_t = c0
        x1, y1, x2, y2 = roi
        while True:
            ok = cap.grab()
            if not ok:
                break
            t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0
            if t >= c1:
                break
            if t + 1e-6 < next_t:
                continue
            ok, frame = cap.retrieve()
            if not ok:
                break
            while next_t <= t + 1e-6:
                next_t += step
            boxes, kpts, ks = det(frame[y1:y2, x1:x2])
            boxes = boxes + np.array([x1, y1, x1, y1])
            kpts = kpts + np.array([x1, y1])
            for b, k, s in zip(boxes, kpts, ks):
                B.append(b)
                K.append(k)
                KS.append(s)
                F.append(appearance.foot_point(b, k, s))
                A.append(appearance.signature(frame, b, k, s))
            ts.append(t)
            offs.append(len(B))
            if len(ts) % 20 == 0:
                _progress(t - start_s, end_s - start_s, started)
        Chunk(
            t=np.array(ts), offsets=np.array(offs),
            boxes=np.array(B).reshape(-1, 4), kpts=np.array(K).reshape(-1, 17, 2), kscore=np.array(KS).reshape(-1, 17),
            feet_px=np.array(F).reshape(-1, 2), app=np.array(A).reshape(-1, appearance.DIM),
        ).save(out)

    if todo == [-1]:
        process(start_s, end_s, paths[0])
    else:
        for c in todo:
            process(max(c * CHUNK_S, start_s), min((c + 1) * CHUNK_S, end_s), cache_dir / f"det_{tag}_{c:04d}.npz")
    _progress(end_s - start_s, end_s - start_s, started, "done\n")
    cap.release()
    return paths


def load_frames(paths: list[Path], cal: Calibration):
    """Turn cached chunks into per-frame detections in court metres, for the tracker."""
    from .tracking import FrameDetections

    frames, raw = [], []
    for p in paths:
        ch = Chunk.load(p)
        feet_m = cal.to_court(ch.feet_px) if len(ch.feet_px) else np.zeros((0, 2))
        for i, t in enumerate(ch.t):
            a, b = ch.offsets[i], ch.offsets[i + 1]
            frames.append(FrameDetections(t=float(t), feet=feet_m[a:b], boxes=ch.boxes[a:b], appearance=ch.app[a:b],
                                          kpts=ch.kpts[a:b], kscore=ch.kscore[a:b]))
            raw.append((ch, a, b))
    return frames, raw
