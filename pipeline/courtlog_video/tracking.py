"""Track exactly four padel players in court coordinates, with stable IDs.

Padel always has four players, two per side of the net, so instead of a general multi-object
tracker that creates and drops tracks, we keep four fixed identity slots. Each sampled frame,
detections are matched to slots (Hungarian algorithm) using predicted court position plus a
shirt-colour signature. The idea of using low-confidence detections and motion prediction is
borrowed from ByteTrack (Zhang et al., 2022, MIT licence); this file is an original implementation.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import linear_sum_assignment

from .court import NET_Y, in_court

N_PLAYERS = 4
COURT_MARGIN_M = 1.5  # players step a little outside the lines (and the glass is ~0 m away)
INF = 1e6


@dataclass
class FrameDetections:
    t: float
    feet: np.ndarray  # (N, 2) court metres
    boxes: np.ndarray  # (N, 4) pixels x1, y1, x2, y2
    appearance: np.ndarray  # (N, K) L1-normalised colour histograms
    score: np.ndarray | None = None  # (N,) optional detector or pose confidence
    kpts: np.ndarray | None = None  # (N, 17, 2) pixels, COCO order
    kscore: np.ndarray | None = None  # (N, 17)


@dataclass
class Tracks:
    t: np.ndarray  # (F,)
    xy: np.ndarray  # (F, 4, 2) court metres, NaN when not seen
    det: np.ndarray  # (F, 4) detection index per slot, -1 when not seen
    boxes: np.ndarray  # (F, 4, 4) pixels, NaN when not seen
    kpts: np.ndarray | None = None  # (F, 4, 17, 2) pixels, NaN when not seen
    kscore: np.ndarray | None = None  # (F, 4, 17)
    swaps: list[dict] = field(default_factory=list)

    def save(self, path) -> None:
        extra = {} if self.kpts is None else {"kpts": self.kpts, "kscore": self.kscore}
        np.savez_compressed(path, t=self.t, xy=self.xy, det=self.det, boxes=self.boxes, **extra)

    @classmethod
    def load(cls, path) -> "Tracks":
        d = np.load(path)
        return cls(t=d["t"], xy=d["xy"], det=d["det"], boxes=d["boxes"],
                   kpts=d["kpts"] if "kpts" in d else None, kscore=d["kscore"] if "kscore" in d else None)


def bhattacharyya(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Distance 0 (same) .. 1 (no overlap) between rows of a and rows of b."""
    bc = np.sqrt(np.clip(a, 0, None))[:, None, :] * np.sqrt(np.clip(b, 0, None))[None, :, :]
    return np.sqrt(np.clip(1.0 - bc.sum(axis=2), 0.0, 1.0))


def filter_detections(fd: FrameDetections, margin: float = COURT_MARGIN_M) -> tuple[FrameDetections, np.ndarray]:
    """Drop detections whose feet are off court (reflections, spectators, next court)."""
    keep = in_court(fd.feet, margin) if len(fd.feet) else np.zeros(0, bool)
    idx = np.flatnonzero(keep)
    return FrameDetections(
        t=fd.t,
        feet=fd.feet[idx].reshape(-1, 2),
        boxes=fd.boxes[idx].reshape(-1, 4),
        appearance=fd.appearance[idx],
        score=None if fd.score is None else fd.score[idx],
        kpts=None if fd.kpts is None else fd.kpts[idx],
        kscore=None if fd.kscore is None else fd.kscore[idx],
    ), idx


@dataclass
class _Slot:
    pos: np.ndarray
    vel: np.ndarray
    last_t: float
    app: np.ndarray


class FourPlayerTracker:
    def __init__(self, app_weight: float = 2.0, base_gate_m: float = 1.5, gate_growth_ms: float = 6.0, max_gate_m: float = 8.0):
        self.app_weight = app_weight
        self.base_gate_m = base_gate_m
        self.gate_growth_ms = gate_growth_ms
        self.max_gate_m = max_gate_m
        self.slots: list[_Slot] | None = None

    def _try_init(self, fd: FrameDetections) -> np.ndarray | None:
        near = [i for i in range(len(fd.feet)) if fd.feet[i, 1] < NET_Y]
        far = [i for i in range(len(fd.feet)) if fd.feet[i, 1] >= NET_Y]
        if len(near) < 2 or len(far) < 2:
            return None
        # Keep the two nearest to each baseline-centre if there are extras.
        def pick(ids, y_ref):
            ids = sorted(ids, key=lambda i: abs(fd.feet[i, 1] - y_ref))[:2]
            return sorted(ids, key=lambda i: fd.feet[i, 0])  # left, right

        order = pick(near, 3.0) + pick(far, 17.0)
        self.slots = [_Slot(fd.feet[i].copy(), np.zeros(2), fd.t, fd.appearance[i].copy()) for i in order]
        return np.array(order)

    def step(self, fd: FrameDetections) -> np.ndarray:
        """Returns, for each of the 4 slots, the index of its detection in fd (or -1)."""
        if self.slots is None:
            got = self._try_init(fd)
            return got if got is not None else -np.ones(N_PLAYERS, int)
        n = len(fd.feet)
        out = -np.ones(N_PLAYERS, int)
        if n == 0:
            return out
        pred = np.array([s.pos + s.vel * min(fd.t - s.last_t, 0.5) for s in self.slots])
        unseen = np.array([fd.t - s.last_t for s in self.slots])
        gate = np.minimum(self.base_gate_m + self.gate_growth_ms * unseen, self.max_gate_m)
        dist = np.sqrt(((pred[:, None, :] - fd.feet[None, :, :]) ** 2).sum(axis=2))
        app = bhattacharyya(np.array([s.app for s in self.slots]), fd.appearance)
        cost = dist + self.app_weight * app
        cost[dist > gate[:, None]] = INF
        rows, cols = linear_sum_assignment(cost)
        for r, c in zip(rows, cols):
            if cost[r, c] >= INF:
                continue
            s = self.slots[r]
            dt = max(fd.t - s.last_t, 1e-3)
            v = (fd.feet[c] - s.pos) / dt
            s.vel = 0.6 * s.vel + 0.4 * v if dt < 1.0 else np.zeros(2)
            s.pos = fd.feet[c].copy()
            s.last_t = fd.t
            s.app = 0.9 * s.app + 0.1 * fd.appearance[c]
            s.app = s.app / max(s.app.sum(), 1e-9)
            out[r] = c
        return out


def track(frames: list[FrameDetections], **kw) -> Tracks:
    """Run the four-player tracker over every sampled frame. Detections index into the *unfiltered* lists."""
    tr = FourPlayerTracker(**kw)
    nf = len(frames)
    t = np.array([f.t for f in frames], dtype=float)
    xy = np.full((nf, N_PLAYERS, 2), np.nan)
    boxes = np.full((nf, N_PLAYERS, 4), np.nan)
    det = -np.ones((nf, N_PLAYERS), int)
    has_k = any(f.kpts is not None for f in frames)
    kpts = np.full((nf, N_PLAYERS, 17, 2), np.nan) if has_k else None
    kscore = np.zeros((nf, N_PLAYERS, 17)) if has_k else None
    for i, fd in enumerate(frames):
        ffd, idx = filter_detections(fd)
        a = tr.step(ffd)
        for s in range(N_PLAYERS):
            if a[s] >= 0:
                xy[i, s] = ffd.feet[a[s]]
                boxes[i, s] = ffd.boxes[a[s]]
                det[i, s] = idx[a[s]]
                if has_k and ffd.kpts is not None:
                    kpts[i, s] = ffd.kpts[a[s]]
                    kscore[i, s] = ffd.kscore[a[s]]
    return Tracks(t=t, xy=xy, det=det, boxes=boxes, kpts=kpts, kscore=kscore)


def apply_swaps(tracks: Tracks, swaps: list[dict]) -> Tracks:
    """Apply manual ID corrections: each {"t": seconds, "a": slot, "b": slot} swaps a and b from t onwards."""
    xy, det, boxes = tracks.xy.copy(), tracks.det.copy(), tracks.boxes.copy()
    kpts = None if tracks.kpts is None else tracks.kpts.copy()
    kscore = None if tracks.kscore is None else tracks.kscore.copy()
    arrays = [x for x in (xy, det, boxes, kpts, kscore) if x is not None]
    for sw in sorted(swaps, key=lambda s: s["t"]):
        a, b = int(sw["a"]), int(sw["b"])
        m = tracks.t >= float(sw["t"])
        for arr in arrays:
            arr[m, a], arr[m, b] = arr[m, b].copy(), arr[m, a].copy()
    return Tracks(t=tracks.t, xy=xy, det=det, boxes=boxes, kpts=kpts, kscore=kscore, swaps=list(swaps))


def find_changeovers(tracks: Tracks, min_players: int = 3, window_s: float = 45.0, hold_s: float = 5.0) -> list[dict]:
    """Times when players changed ends (at least min_players crossed the net within window_s).

    A crossing only counts if the player stays on the new side for hold_s, so a player who runs
    round the net post for a ball does not count.
    """
    crossings = []  # (time, slot)
    for s in range(N_PLAYERS):
        y = tracks.xy[:, s, 1]
        valid = ~np.isnan(y)
        ts, side = tracks.t[valid], (y[valid] >= NET_Y).astype(int)
        if len(side) < 2:
            continue
        cur, i = side[0], 1
        while i < len(side):
            if side[i] != cur:
                j = i
                while j < len(side) and side[j] != cur and ts[j] - ts[i] < hold_s:
                    j += 1
                if j == len(side) or ts[j] - ts[i] >= hold_s:
                    crossings.append((float(ts[i]), s))
                    cur = side[i]
                i = j
            else:
                i += 1
    crossings.sort()
    events, used = [], set()
    for k, (tk, _) in enumerate(crossings):
        if k in used:
            continue
        group = [j for j, (tj, _) in enumerate(crossings) if j not in used and 0 <= tj - tk <= window_s]
        slots = {crossings[j][1] for j in group}
        if len(slots) >= min_players:
            used.update(group)
            ts = [crossings[j][0] for j in group]
            events.append({"start": min(ts), "end": max(ts), "players": sorted(slots)})
    return events
