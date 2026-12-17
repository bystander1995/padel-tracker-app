"""Pictures and videos: calibration check, annotated video with mini-map, heatmaps, player sheets."""
from __future__ import annotations

import sys
from pathlib import Path

import cv2
import numpy as np

from .court import COURT_LENGTH, COURT_LINES, COURT_WIDTH, NET_Y, Calibration
from .tracking import N_PLAYERS, Tracks

# BGR. Brighton blue, white, yellow, orange.
COLOURS = [(186, 87, 0), (255, 255, 255), (0, 205, 255), (0, 140, 255)]
NAVY = (76, 35, 0)


def name_of(slot: int, labels: dict) -> str:
    return labels.get("names", {}).get(str(slot), f"P{slot + 1}")


def draw_court(img: np.ndarray, cal: Calibration, colour=(0, 255, 255), thickness: int = 2) -> np.ndarray:
    """Draw the fitted court lines onto a frame (dense sampling so perspective curves are right)."""
    for a, b in COURT_LINES:
        pts = np.linspace(a, b, 40)
        px = cal.to_pixels(pts)
        if np.isfinite(px).all():
            cv2.polylines(img, [px.astype(np.int32).reshape(-1, 1, 2)], False, colour, thickness, cv2.LINE_AA)
    return img


def calibration_check(frame: np.ndarray, cal: Calibration) -> np.ndarray:
    img = draw_court(frame.copy(), cal)
    for name, (x, y) in cal.points.items():
        cv2.circle(img, (int(x), int(y)), 7, (0, 0, 255), 2, cv2.LINE_AA)
        cv2.putText(img, name, (int(x) + 8, int(y) - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 1, cv2.LINE_AA)
    cv2.putText(img, f"reprojection error {cal.reprojection_error_px():.1f}px", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 255), 2, cv2.LINE_AA)
    return img


def minimap(xy_now: np.ndarray, trails: np.ndarray, labels: dict, scale: float = 14.0) -> np.ndarray:
    """Top-down court: far baseline at the top, as the camera sees it."""
    pad = 10
    w, h = int(COURT_WIDTH * scale) + 2 * pad, int(COURT_LENGTH * scale) + 2 * pad
    img = np.full((h, w, 3), (60, 120, 40), np.uint8)

    def p(x, y):
        return int(pad + x * scale), int(pad + (COURT_LENGTH - y) * scale)

    for a, b in COURT_LINES:
        cv2.line(img, p(*a), p(*b), (255, 255, 255), 1, cv2.LINE_AA)
    cv2.line(img, p(0, NET_Y), p(COURT_WIDTH, NET_Y), (40, 40, 40), 3)
    for s in range(N_PLAYERS):
        tr = trails[:, s]
        tr = tr[~np.isnan(tr).any(axis=1)]
        if len(tr) > 1:
            cv2.polylines(img, [np.array([p(*q) for q in tr], np.int32).reshape(-1, 1, 2)], False, COLOURS[s], 1, cv2.LINE_AA)
        if not np.isnan(xy_now[s]).any():
            cv2.circle(img, p(*xy_now[s]), 6, COLOURS[s], -1, cv2.LINE_AA)
            cv2.circle(img, p(*xy_now[s]), 6, (0, 0, 0), 1, cv2.LINE_AA)
    return img


def annotate_video(video: Path, out: Path, cal: Calibration, tracks: Tracks, labels: dict,
                   start_s: float = 0.0, duration_s: float = 60.0, max_width: int = 1280) -> Path:
    cap = cv2.VideoCapture(str(video))
    fps = float(cap.get(cv2.CAP_PROP_FPS)) or 30.0
    cap.set(cv2.CAP_PROP_POS_MSEC, start_s * 1000)
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    k = min(1.0, max_width / W)
    size = (int(W * k) // 2 * 2, int(H * k) // 2 * 2)
    writer = cv2.VideoWriter(str(out), cv2.VideoWriter_fourcc(*"mp4v"), fps, size)
    trail_n = int(3 * 10)  # ~3 s of samples at 10 fps
    n = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0
        if t > start_s + duration_s:
            break
        i = int(np.clip(np.searchsorted(tracks.t, t), 0, len(tracks.t) - 1))
        if i > 0 and abs(tracks.t[i - 1] - t) < abs(tracks.t[i] - t):
            i -= 1
        draw_court(frame, cal, (0, 220, 255), 1)
        if abs(tracks.t[i] - t) < 0.3:
            for s in range(N_PLAYERS):
                b = tracks.boxes[i, s]
                if np.isnan(b).any():
                    continue
                x1, y1, x2, y2 = b.astype(int)
                cv2.rectangle(frame, (x1, y1), (x2, y2), COLOURS[s], 2)
                label = name_of(s, labels)
                tw = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.8, 2)[0][0]
                x1 = int(np.clip(x1, 0, frame.shape[1] - tw - 4))
                cv2.putText(frame, label, (x1, max(15, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 4, cv2.LINE_AA)
                cv2.putText(frame, label, (x1, max(15, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, COLOURS[s], 2, cv2.LINE_AA)
                fx, fy = cal.to_pixels(tracks.xy[i, s : s + 1])[0]
                cv2.circle(frame, (int(fx), int(fy)), 5, COLOURS[s], -1)
        frame = cv2.resize(frame, size)
        mm = minimap(tracks.xy[i], tracks.xy[max(0, i - trail_n) : i + 1], labels, scale=size[1] / 2 / (COURT_LENGTH + 2))
        mh, mw = mm.shape[:2]
        frame[size[1] - mh - 10 : size[1] - 10, size[0] - mw - 10 : size[0] - 10] = mm
        cv2.putText(frame, f"{int(t // 60)}:{t % 60:04.1f}", (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2, cv2.LINE_AA)
        writer.write(frame)
        n += 1
        if n % 100 == 0:
            sys.stderr.write(f"\rWriting annotated video: {t - start_s:5.1f}/{duration_s:.0f}s")
    writer.release()
    cap.release()
    sys.stderr.write("\n")
    return out


def heatmap_image(grid: np.ndarray, title: str, lines: list[str], cell_px: int = 24) -> np.ndarray:
    """Own-half heatmap: baseline at the bottom, net at the top."""
    g = grid / grid.max() if grid.max() > 0 else grid
    img = cv2.applyColorMap((np.flipud(g) * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)
    img = cv2.resize(img, (grid.shape[1] * cell_px, grid.shape[0] * cell_px), interpolation=cv2.INTER_NEAREST)
    img = cv2.GaussianBlur(img, (0, 0), cell_px * 0.6)
    s = cell_px * grid.shape[1] / COURT_WIDTH
    h = img.shape[0]
    W = (255, 255, 255)
    cv2.rectangle(img, (0, 0), (img.shape[1] - 1, h - 1), W, 2)
    cv2.line(img, (0, 3), (img.shape[1], 3), (200, 200, 200), 5)  # net
    sy = int(h - (NET_Y - 6.95) * s)
    cv2.line(img, (0, sy), (img.shape[1], sy), W, 1)
    cv2.line(img, (img.shape[1] // 2, 0), (img.shape[1] // 2, sy), W, 1)
    ny = int(h - (NET_Y - 4.0) * s)
    cv2.line(img, (0, ny), (img.shape[1], ny), (180, 180, 180), 1, cv2.LINE_4)
    panel = np.full((h, 470, 3), (251, 242, 234), np.uint8)
    cv2.putText(panel, title, (16, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.0, NAVY, 2, cv2.LINE_AA)
    for k, line in enumerate(lines):
        cv2.putText(panel, line, (16, 85 + 34 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.65, NAVY, 1, cv2.LINE_AA)
    cv2.putText(panel, "net at top, your baseline at bottom", (16, h - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (120, 120, 120), 1, cv2.LINE_AA)
    return np.hstack([img, panel])


def player_sheet(video: Path, tracks: Tracks, labels: dict, times: list[float], title: str, thumb_h: int = 180) -> np.ndarray:
    """Grid of crops: one row per player, one column per time. Used for labelling and ID review."""
    cap = cv2.VideoCapture(str(video))
    rows = []
    for s in range(N_PLAYERS):
        cells = []
        for t in times:
            i = int(np.clip(np.searchsorted(tracks.t, t), 0, len(tracks.t) - 1))
            # nearest sample where this player was seen
            seen = np.flatnonzero(~np.isnan(tracks.boxes[:, s, 0]))
            cell = np.full((thumb_h, thumb_h // 2 * 1 + 40, 3), 40, np.uint8)
            if len(seen):
                j = seen[np.argmin(np.abs(seen - i))]
                cap.set(cv2.CAP_PROP_POS_MSEC, tracks.t[j] * 1000)
                ok, frame = cap.read()
                if ok:
                    x1, y1, x2, y2 = tracks.boxes[j, s]
                    pad = 0.15 * (y2 - y1)
                    crop = frame[max(0, int(y1 - pad)) : int(y2 + pad), max(0, int(x1 - pad)) : int(x2 + pad)]
                    if crop.size:
                        r = thumb_h / crop.shape[0]
                        crop = cv2.resize(crop, (max(1, int(crop.shape[1] * r)), thumb_h))
                        cell = np.full((thumb_h, max(crop.shape[1], 100), 3), 40, np.uint8)
                        cell[:, : crop.shape[1]] = crop[:, : cell.shape[1]]
                cv2.putText(cell, f"{int(tracks.t[j] // 60)}:{int(tracks.t[j] % 60):02d}", (4, thumb_h - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1)
            cells.append(cell)
        hmax = thumb_h
        label = np.full((hmax, 110, 3), COLOURS[s], np.uint8)
        cv2.putText(label, f"ID {s + 1}", (8, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 2)
        nm = name_of(s, labels)
        if nm != f"P{s + 1}":
            cv2.putText(label, nm[:9], (8, 80), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 1)
        rows.append(np.hstack([label] + cells))
    cap.release()
    width = max(r.shape[1] for r in rows)
    rows = [np.hstack([r, np.full((r.shape[0], width - r.shape[1], 3), 255, np.uint8)]) for r in rows]
    words, lines_, cur = title.split(), [], ""
    for w_ in words:  # wrap the title to the sheet width
        if cv2.getTextSize(cur + " " + w_, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 1)[0][0] > width - 20 and cur:
            lines_.append(cur)
            cur = w_
        else:
            cur = (cur + " " + w_).strip()
    lines_.append(cur)
    head = np.full((14 + 26 * len(lines_), width, 3), 255, np.uint8)
    for k, ln in enumerate(lines_):
        cv2.putText(head, ln, (10, 30 + 26 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.6, NAVY, 1, cv2.LINE_AA)
    return np.vstack([head] + rows)
