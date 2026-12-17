"""Movement stats from a player's court-metre track. Pure numpy/scipy, fully unit-tested."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.signal import savgol_filter

from .court import COURT_LENGTH, COURT_WIDTH, NET_Y, SERVICE_FROM_NET

NET_ZONE_M = 4.0  # within 4 m of the net = "at the net" (agreed with Harry 2026-12-17)
BACK_ZONE_M = SERVICE_FROM_NET  # behind the service line = "at the back"
MAX_SPEED_MS = 8.0  # faster steps than this are tracking errors, not running
MAX_GAP_S = 1.0  # gaps up to this long are interpolated; longer gaps break the track


def fill_gaps(t: np.ndarray, xy: np.ndarray, max_gap_s: float = MAX_GAP_S) -> np.ndarray:
    """Linearly interpolate missing (NaN) positions across gaps no longer than max_gap_s."""
    t = np.asarray(t, dtype=float)
    out = np.array(xy, dtype=float, copy=True)
    valid = ~np.isnan(out).any(axis=1)
    if valid.sum() < 2:
        return out
    idx = np.flatnonzero(valid)
    for a, b in zip(idx[:-1], idx[1:]):
        if b - a > 1 and t[b] - t[a] <= max_gap_s:
            w = (t[a + 1 : b] - t[a]) / (t[b] - t[a])
            out[a + 1 : b] = out[a] + w[:, None] * (out[b] - out[a])
    return out


def _segments(valid: np.ndarray) -> list[tuple[int, int]]:
    """[start, end) index ranges of consecutive True values."""
    segs, start = [], None
    for i, v in enumerate(valid):
        if v and start is None:
            start = i
        elif not v and start is not None:
            segs.append((start, i))
            start = None
    if start is not None:
        segs.append((start, len(valid)))
    return segs


def smooth(t: np.ndarray, xy: np.ndarray, window_s: float = 1.0) -> np.ndarray:
    """Savitzky-Golay smoothing of each continuous stretch (NaNs are left as NaN)."""
    t = np.asarray(t, dtype=float)
    out = np.array(xy, dtype=float, copy=True)
    if len(t) < 2:
        return out
    dt = float(np.median(np.diff(t)))
    win = max(5, int(round(window_s / dt)) | 1)  # odd, >= 5
    valid = ~np.isnan(out).any(axis=1)
    for a, b in _segments(valid):
        n = b - a
        w = min(win, n if n % 2 else n - 1)
        if w >= 5:
            out[a:b] = savgol_filter(out[a:b], w, 2, axis=0)
    return out


MIN_STEP_M = 0.2  # movement smaller than this (detection jitter while standing) is not counted


def distance_m(t: np.ndarray, xy: np.ndarray, max_speed: float = MAX_SPEED_MS, min_step: float = MIN_STEP_M) -> float:
    """Total path length in metres.

    Distance is only added once the player has moved at least min_step from the last counted point,
    so foot-detection jitter while standing still doesn't add up to phantom metres. Steps faster than
    max_speed (tracking errors) and gaps (NaN) are skipped and restart the count.
    """
    t = np.asarray(t, dtype=float)
    xy = np.asarray(xy, dtype=float)
    total, anchor, anchor_t = 0.0, None, 0.0
    for ti, p in zip(t, xy):
        if np.isnan(p).any():
            anchor = None
            continue
        if anchor is None:
            anchor, anchor_t = p, ti
            continue
        d = float(np.hypot(*(p - anchor)))
        if d < min_step:
            continue
        if ti > anchor_t and d / (ti - anchor_t) <= max_speed:
            total += d
        anchor, anchor_t = p, ti
    return total


def zone_of(y: np.ndarray) -> np.ndarray:
    """0 = net, 1 = transition, 2 = back, -1 = unknown. Measured from the net on the player's own side."""
    y = np.asarray(y, dtype=float)
    d = np.abs(y - NET_Y)
    z = np.where(d <= NET_ZONE_M, 0, np.where(d > BACK_ZONE_M, 2, 1))
    return np.where(np.isnan(y), -1, z)


def fold_to_own_half(xy: np.ndarray) -> np.ndarray:
    """Rotate far-half points 180 degrees onto the near half.

    Result: x = metres from the player's LEFT side wall (as they face the net),
    y = metres from their OWN baseline (0..10, net at 10). Keeps stats meaningful when players change ends.
    """
    xy = np.array(xy, dtype=float, copy=True).reshape(-1, 2)
    far = xy[:, 1] >= NET_Y
    xy[far, 0] = COURT_WIDTH - xy[far, 0]
    xy[far, 1] = COURT_LENGTH - xy[far, 1]
    return xy


def heatmap(xy: np.ndarray, cell_m: float = 0.5) -> np.ndarray:
    """Fraction of observed time in each cell of the player's own half (see fold_to_own_half).

    Shape (rows, cols) = (10 / cell_m, 10 / cell_m); row 0 is the baseline, the last row is at the net.
    """
    xy = fold_to_own_half(xy)
    xy = xy[~np.isnan(xy).any(axis=1)]
    ny, nx = int(round(NET_Y / cell_m)), int(round(COURT_WIDTH / cell_m))
    if len(xy) == 0:
        return np.zeros((ny, nx))
    x = np.clip(xy[:, 0], 0, COURT_WIDTH - 1e-9)
    y = np.clip(xy[:, 1], 0, NET_Y - 1e-9)
    grid, _, _ = np.histogram2d(y, x, bins=[ny, nx], range=[[0, NET_Y], [0, COURT_WIDTH]])
    return grid / grid.sum()


@dataclass
class PlayerStats:
    observed_s: float
    distance_m: float
    avg_x: float | None
    avg_y: float | None
    net_pct: float
    transition_pct: float
    back_pct: float
    near_side_pct: float

    def to_json(self) -> dict:
        r = lambda v, n=2: None if v is None else round(float(v), n)  # noqa: E731
        return {
            "observedSeconds": r(self.observed_s, 1),
            "distanceMetres": r(self.distance_m, 1),
            "averagePosition": None if self.avg_x is None else {"x": r(self.avg_x), "y": r(self.avg_y)},
            "zones": {"netPct": r(self.net_pct, 1), "transitionPct": r(self.transition_pct, 1), "backPct": r(self.back_pct, 1)},
            "nearSidePct": r(self.near_side_pct, 1),
        }


def player_stats(t: np.ndarray, xy_raw: np.ndarray) -> tuple[PlayerStats, np.ndarray]:
    """Stats for one player. Returns the stats and the cleaned (filled + smoothed) track."""
    t = np.asarray(t, dtype=float)
    xy = smooth(t, fill_gaps(t, xy_raw))
    valid = ~np.isnan(xy).any(axis=1)
    dt = np.diff(t, append=t[-1] + (np.median(np.diff(t)) if len(t) > 1 else 0))
    obs = float(dt[valid].sum())
    if obs == 0:
        return PlayerStats(0.0, 0.0, None, None, 0.0, 0.0, 0.0, 0.0), xy
    z = zone_of(xy[:, 1])
    pct = lambda m: 100.0 * float(dt[valid & m].sum()) / obs  # noqa: E731
    # Average position is reported on the player's own half, folded onto the near half, so it
    # stays meaningful when players change ends.
    own = fold_to_own_half(xy)
    x_own, y_own = own[:, 0], own[:, 1]
    w = dt[valid]
    return (
        PlayerStats(
            observed_s=obs,
            distance_m=distance_m(t, xy),
            avg_x=float(np.average(x_own[valid], weights=w)),
            avg_y=float(np.average(y_own[valid], weights=w)),
            net_pct=pct(z == 0),
            transition_pct=pct(z == 1),
            back_pct=pct(z == 2),
            near_side_pct=pct(xy[:, 1] < NET_Y),
        ),
        xy,
    )
