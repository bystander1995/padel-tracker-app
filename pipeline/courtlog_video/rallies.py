"""Rallies vs dead time, from the soundtrack (ball strikes) and player movement.

Ball strikes in padel are short, sharp bangs, so an onset detector on the high-frequency energy of
the soundtrack finds most of them. Sounds from neighbouring courts are rejected by requiring that
the players on *this* court are moving during a rally.
"""
from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy.signal import butter, find_peaks, sosfiltfilt

AUDIO_RATE = 16000

# Defaults; tune on real footage (see DEVLOG).
MAX_HIT_GAP_S = 3.5  # longer silence than this ends a rally
MIN_HITS = 3  # serve, return and at least one more shot
PAD_BEFORE_S = 1.5
PAD_AFTER_S = 1.5
MIN_RALLY_MOVE_MS = 0.8  # mean speed of the four players during a real rally
MOVE_ONLY_SPEED_MS = 1.4  # without audio: sustained mean speed that counts as a rally
MOVE_ONLY_MIN_S = 4.0


def have_ffmpeg() -> bool:
    return shutil.which("ffmpeg") is not None


def load_audio(video: Path, rate: int = AUDIO_RATE) -> np.ndarray | None:
    """Mono float32 audio via ffmpeg, or None if ffmpeg is missing or the video has no sound."""
    if not have_ffmpeg():
        return None
    cmd = ["ffmpeg", "-v", "error", "-i", str(video), "-vn", "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"]
    try:
        raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    except subprocess.CalledProcessError:
        return None
    if not raw:
        return None
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def detect_hits(audio: np.ndarray, rate: int = AUDIO_RATE, hop_s: float = 0.01, min_gap_s: float = 0.25, k_db: float = 12.0, rise_db: float = 6.0) -> tuple[np.ndarray, np.ndarray]:
    """Times (s) and strengths of impulsive sounds that look like ball strikes.

    High-pass at 1.5 kHz (racket/ball bangs are bright; voices and footsteps mostly aren't), then
    look for sudden jumps of the energy envelope well above its running median.
    """
    if audio is None or len(audio) < rate // 2:
        return np.zeros(0), np.zeros(0)
    sos = butter(4, 1500, btype="highpass", fs=rate, output="sos")
    x = sosfiltfilt(sos, audio)
    hop = int(rate * hop_s)
    n = len(x) // hop
    env = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(axis=1) + 1e-12)
    db = 20 * np.log10(env)
    # Local background level: running median over ~2 s.
    win = int(2.0 / hop_s) | 1
    from numpy.lib.stride_tricks import sliding_window_view

    background = np.median(sliding_window_view(np.pad(db, win // 2, mode="edge"), win), axis=1)[: len(db)]
    above = db - background
    rise = np.diff(db, prepend=db[0])  # strikes start abruptly
    score = np.where(rise > rise_db, above, 0.0)
    peaks, props = find_peaks(score, height=k_db, distance=max(1, int(min_gap_s / hop_s)))
    return peaks * hop_s, props["peak_heights"]


def team_speed(t: np.ndarray, xy: np.ndarray) -> np.ndarray:
    """Mean speed (m/s) of the players seen at each sample. xy: (F, 4, 2) cleaned tracks."""
    v = np.full(len(t), np.nan)
    if len(t) < 2:
        return v
    d = np.sqrt((np.diff(xy, axis=0) ** 2).sum(axis=2))  # (F-1, 4)
    dt = np.diff(t)[:, None]
    sp = d / np.where(dt > 0, dt, np.nan)
    sp[sp > 9] = np.nan  # tracking glitches
    with np.errstate(all="ignore"):
        v[1:] = np.nanmean(sp, axis=1)
    return v


def _mean_speed(t: np.ndarray, speed: np.ndarray, a: float, b: float) -> float:
    m = (t >= a) & (t <= b) & ~np.isnan(speed)
    return float(speed[m].mean()) if m.any() else float("nan")


@dataclass
class Rally:
    start: float
    end: float
    hits: list[float]
    source: str  # "audio" | "movement"

    def to_json(self) -> dict:
        return {"start": round(self.start, 2), "end": round(self.end, 2), "hits": [round(h, 2) for h in self.hits], "source": self.source}


def segment_rallies(hit_t: np.ndarray, t: np.ndarray, speed: np.ndarray, duration: float,
                    max_gap: float = MAX_HIT_GAP_S, min_hits: int = MIN_HITS, min_move: float = MIN_RALLY_MOVE_MS) -> list[Rally]:
    """Group hits into rallies; keep groups where this court's players were actually moving."""
    rallies: list[Rally] = []
    if len(hit_t):
        groups, cur = [], [float(hit_t[0])]
        for h in hit_t[1:]:
            if h - cur[-1] <= max_gap:
                cur.append(float(h))
            else:
                groups.append(cur)
                cur = [float(h)]
        groups.append(cur)
        for g in groups:
            if len(g) < min_hits:
                continue
            mv = _mean_speed(t, speed, g[0], g[-1])
            if not np.isnan(mv) and mv < min_move:
                continue  # sounds without movement here: probably the next court
            rallies.append(Rally(max(0.0, g[0] - PAD_BEFORE_S), min(duration, g[-1] + PAD_AFTER_S), g, "audio"))
    else:
        rallies = movement_rallies(t, speed, duration)
    # Merge overlaps created by padding.
    merged: list[Rally] = []
    for r in sorted(rallies, key=lambda r: r.start):
        if merged and r.start <= merged[-1].end:
            merged[-1].end = max(merged[-1].end, r.end)
            merged[-1].hits += r.hits
        else:
            merged.append(r)
    return merged


def movement_rallies(t: np.ndarray, speed: np.ndarray, duration: float, thr: float = MOVE_ONLY_SPEED_MS, min_len: float = MOVE_ONLY_MIN_S) -> list[Rally]:
    """Fallback without sound: stretches where the players keep moving fast."""
    if len(t) < 3:
        return []
    dt = float(np.median(np.diff(t)))
    k = max(1, int(round(1.0 / dt)))
    s = np.nan_to_num(speed, nan=0.0)
    smooth = np.convolve(s, np.ones(k) / k, mode="same")
    on = smooth >= thr
    out, i = [], 0
    while i < len(on):
        if on[i]:
            j = i
            while j < len(on) and on[j]:
                j += 1
            if t[j - 1] - t[i] >= min_len:
                out.append(Rally(max(0.0, t[i] - 1.0), min(duration, t[j - 1] + 1.0), [], "movement"))
            i = j
        else:
            i += 1
    return out


def media_duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
                         check=True, capture_output=True, text=True).stdout.strip()
    return float(out)


def cut_and_join(video: Path, spans: list[tuple[float, float]], out: Path, work: Path, prefix: str = "part") -> list[dict]:
    """Cut each (start, end) span from video and join them into out. Returns where each span landed in out."""
    work.mkdir(parents=True, exist_ok=True)
    parts, mapping, pos = [], [], 0.0
    for i, (a, b) in enumerate(spans):
        p = work / f"{prefix}_{i:04d}_{a:.2f}_{b:.2f}.mp4"
        if not p.exists():
            tmp = p.with_name(p.stem + ".tmp.mp4")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.2f}", "-to", f"{b:.2f}", "-i", str(video),
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
                            "-movflags", "+faststart", str(tmp)], check=True)
            tmp.replace(p)
        dur = media_duration(p)
        mapping.append({"srcStart": round(a, 3), "srcEnd": round(b, 3), "outStart": round(pos, 3), "outEnd": round(pos + dur, 3)})
        pos += dur
        parts.append(p)
    lst = work / f"{prefix}_list.txt"
    lst.write_text("".join(f"file '{p.resolve().as_posix()}'\n" for p in parts))
    tmp_out = out.with_name(out.stem + ".tmp.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", "-movflags", "+faststart", str(tmp_out)], check=True)
    tmp_out.replace(out)
    return mapping


def export_rallies_video(video: Path, rallies: list[Rally], out: Path, work: Path) -> list[dict] | None:
    """'Rallies only' video. Returns a time map [{rally, srcStart, srcEnd, outStart, outEnd}] or None."""
    if not have_ffmpeg() or not rallies:
        return None
    m = cut_and_join(video, [(r.start, r.end) for r in rallies], out, work, "rally")
    for k, seg in enumerate(m):
        seg["rally"] = k
    return m


def src_to_out(mapping: list[dict], t: float) -> float | None:
    """Time in the original video -> time in the rallies-only video (None if t is in dead time)."""
    for s in mapping:
        if s["srcStart"] <= t <= s["srcEnd"]:
            return s["outStart"] + (t - s["srcStart"])
    return None
