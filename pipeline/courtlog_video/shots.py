"""Who hit each shot, and a rough shot type, from hit times + player poses (+ ball track if available).

Padel rule used heavily here: shots always alternate between the two teams. So within a rally we only
have to work out which side hit first, then pick the more likely of the two players on that side.
Shot types are rule-of-thumb guesses from pose and court position, labelled as such in the app.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .court import NET_Y, SERVICE_FROM_NET
from .tracking import N_PLAYERS, Tracks

NOSE, L_SH, R_SH, L_WR, R_WR, L_HIP, R_HIP = 0, 5, 6, 9, 10, 11, 12
KP_THR = 0.3
NET_VOLLEY_M = 4.0

SHOT_TYPES = ["serve", "forehand", "backhand", "volley", "bandeja/vibora", "smash", "lob", "unknown"]


@dataclass
class Shot:
    t: float
    player: int  # slot 0..3
    side: int  # 0 near, 1 far
    type: str
    confidence: float
    first_of_rally: bool
    last_of_rally: bool

    def to_json(self) -> dict:
        return {"t": round(self.t, 2), "player": self.player + 1, "side": "near" if self.side == 0 else "far",
                "type": self.type, "confidence": round(self.confidence, 2),
                "firstOfRally": self.first_of_rally, "lastOfRally": self.last_of_rally}


def _nearest(t: np.ndarray, x: float) -> int:
    i = int(np.clip(np.searchsorted(t, x), 0, len(t) - 1))
    return i - 1 if i > 0 and abs(t[i - 1] - x) < abs(t[i] - x) else i


def wrist_activity(tracks: Tracks, th: float, before: float = 0.35, after: float = 0.15) -> np.ndarray:
    """Per player: peak wrist speed around th, in body-heights per second (0 if unknown)."""
    out = np.zeros(N_PLAYERS)
    if tracks.kpts is None:
        return out
    m = np.flatnonzero((tracks.t >= th - before) & (tracks.t <= th + after))
    if len(m) < 2:
        return out
    for s in range(N_PLAYERS):
        best = 0.0
        for a, b in zip(m[:-1], m[1:]):
            dt = tracks.t[b] - tracks.t[a]
            h = tracks.boxes[b, s, 3] - tracks.boxes[b, s, 1]
            if not dt > 0 or not h > 0:
                continue
            for w in (L_WR, R_WR):
                if tracks.kscore[a, s, w] > KP_THR and tracks.kscore[b, s, w] > KP_THR:
                    v = np.hypot(*(tracks.kpts[b, s, w] - tracks.kpts[a, s, w])) / h / dt
                    best = max(best, float(v))
        out[s] = best
    return out


def ball_proximity(tracks: Tracks, th: float, ball_px: tuple[float, float] | None) -> np.ndarray:
    """Per player: closeness (0..1) of the ball to their wrists at the hit, if the ball is known."""
    out = np.zeros(N_PLAYERS)
    if ball_px is None:
        return out
    i = _nearest(tracks.t, th)
    for s in range(N_PLAYERS):
        b = tracks.boxes[i, s]
        if np.isnan(b).any():
            continue
        h = b[3] - b[1]
        pts = []
        if tracks.kpts is not None:
            pts = [tracks.kpts[i, s, w] for w in (L_WR, R_WR) if tracks.kscore[i, s, w] > KP_THR]
        if not pts:
            pts = [np.array([(b[0] + b[2]) / 2, b[1] + 0.3 * h])]
        d = min(np.hypot(*(np.asarray(ball_px) - p)) for p in pts) / max(h, 1.0)
        out[s] = float(np.exp(-d))
    return out


def attribute_rally(tracks: Tracks, hits: list[float], ball: dict[float, tuple[float, float]] | None = None) -> list[tuple[int, float]]:
    """(player slot, confidence) for each hit of one rally, enforcing that sides alternate."""
    if not hits:
        return []
    scores = []
    sides = []
    for th in hits:
        i = _nearest(tracks.t, th)
        sc = wrist_activity(tracks, th) + 3.0 * ball_proximity(tracks, th, (ball or {}).get(th))
        side = np.where(np.isnan(tracks.xy[i, :, 1]), -1, (tracks.xy[i, :, 1] >= NET_Y).astype(int))
        scores.append(sc)
        sides.append(side)
    best_total, best = -1.0, None
    for first_side in (0, 1):
        total, picks = 0.0, []
        for k, (sc, side) in enumerate(zip(scores, sides)):
            want = first_side if k % 2 == 0 else 1 - first_side
            cand = [s for s in range(N_PLAYERS) if side[s] == want]
            if not cand:
                picks.append((-1, 0.0))
                continue
            s = max(cand, key=lambda c: sc[c])
            other = [c for c in cand if c != s]
            margin = sc[s] - (sc[other[0]] if other else 0.0)
            conf = float(1 - np.exp(-max(margin, 0.0))) if sc[s] > 0 else 0.5 / max(len(cand), 1)
            picks.append((s, conf))
            total += sc[s]
        if total > best_total:
            best_total, best = total, picks
    return best


def classify(tracks: Tracks, th: float, player: int, first: bool, right_handed: bool = True,
             ball_after: list[tuple[float, float, float]] | None = None, frame_h: float | None = None) -> tuple[str, float]:
    """Rough shot type and a 0..1 confidence."""
    i = _nearest(tracks.t, th)
    xy = tracks.xy[i, player]
    if np.isnan(xy).any():
        return "unknown", 0.0
    from_net = abs(xy[1] - NET_Y)
    far_side = xy[1] >= NET_Y
    if first and from_net > SERVICE_FROM_NET - 0.5:
        return "serve", 0.7
    if tracks.kpts is None:
        return ("volley", 0.4) if from_net <= NET_VOLLEY_M else ("unknown", 0.0)
    k, ks = tracks.kpts[i, player], tracks.kscore[i, player]
    b = tracks.boxes[i, player]
    h = max(b[3] - b[1], 1.0)
    head_y = k[NOSE, 1] if ks[NOSE] > KP_THR else b[1] + 0.08 * h
    wrists = [w for w in (L_WR, R_WR) if ks[w] > KP_THR]
    overhead = any(k[w, 1] < head_y - 0.05 * h for w in wrists)
    # Lob: ball climbs a long way in the picture soon after the hit.
    if ball_after and frame_h and not overhead:
        ys = [y for (t, x, y) in ball_after if 0 < t - th <= 1.0]
        if ys and (ball_after[0][2] - min(ys)) > 0.25 * frame_h:
            return "lob", 0.6
    if overhead:
        return ("smash", 0.5) if from_net <= 5.0 else ("bandeja/vibora", 0.5)
    if from_net <= NET_VOLLEY_M:
        return "volley", 0.55
    racket = R_WR if right_handed else L_WR
    if ks[racket] <= KP_THR or not (ks[L_HIP] > KP_THR and ks[R_HIP] > KP_THR):
        return "unknown", 0.0
    mid_x = (k[L_HIP, 0] + k[R_HIP, 0]) / 2
    on_image_right = k[racket, 0] > mid_x
    # Near-side players have their back to the camera (their right = image right); far-side players face it.
    on_players_right = on_image_right != far_side
    on_dominant = on_players_right if right_handed else not on_players_right
    margin = abs(k[racket, 0] - mid_x) / h
    return ("forehand" if on_dominant else "backhand"), float(min(0.8, 0.4 + margin))


def detect_shots(tracks: Tracks, rallies: list[dict], handed: dict[int, bool] | None = None,
                 ball: dict | None = None, frame_h: float | None = None) -> list[Shot]:
    """Shots for every rally. rallies: [{'start','end','hits':[t,...]}]. handed: slot -> right-handed?"""
    handed = handed or {}
    shots: list[Shot] = []
    for r in rallies:
        hits = sorted(r.get("hits", []))
        picks = attribute_rally(tracks, hits, (ball or {}).get("at_hits"))
        for k, (th, (p, conf)) in enumerate(zip(hits, picks)):
            if p < 0:
                continue
            after = (ball or {}).get("after", {}).get(th)
            typ, tconf = classify(tracks, th, p, k == 0, handed.get(p, True), after, frame_h)
            i = _nearest(tracks.t, th)
            side = int(tracks.xy[i, p, 1] >= NET_Y)
            shots.append(Shot(th, p, side, typ, conf * (0.5 + 0.5 * tconf), k == 0, k == len(hits) - 1))
    return shots
