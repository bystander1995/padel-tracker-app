"""Whole pipeline on a small synthetic video, with a fake detector standing in for the models."""
import json

import cv2
import numpy as np
import pytest

from courtlog_video import cli, detect
from courtlog_video.court import LANDMARKS, apply_h, fit_homography

# A camera behind the near baseline, 640x360: near corners wide at the bottom, far corners narrow higher up.
H_M2PX = fit_homography(np.array([[0, 0], [10, 0], [10, 20], [0, 20]], float),
                        np.array([[40, 345], [600, 345], [430, 110], [210, 110]], float))
COLS = [(200, 40, 40), (40, 200, 40), (40, 40, 200), (200, 200, 40)]  # BGR shirts


def paths(t):
    return np.array([
        [2.5 + np.sin(t), 3 + 0.8 * np.cos(t)],
        [7.5 + np.sin(1.3 * t), 2.5 + 0.5 * np.sin(t)],
        [2.5 + 0.5 * np.cos(t), 17.0],
        [7.5, 16.0 + np.sin(t)],
    ])


def player_box(xy):
    fx, fy = apply_h(H_M2PX, xy[None])[0]
    h = 25 + 50 * (fy - 110) / 235  # nearer players look taller
    return np.array([fx - h / 5, fy - h, fx + h / 5, fy])


@pytest.fixture()
def video(tmp_path):
    p = tmp_path / "clip.mp4"
    w = cv2.VideoWriter(str(p), cv2.VideoWriter_fourcc(*"mp4v"), 30, (640, 360))
    for i in range(30 * 8):
        t = i / 30
        img = np.full((360, 640, 3), (90, 140, 60), np.uint8)
        for xy, c in zip(paths(t), COLS):
            x1, y1, x2, y2 = player_box(xy).astype(int)
            cv2.rectangle(img, (x1, y1), (x2, y2), c, -1)
        w.write(img)
    w.release()
    return p


class FakeDetector:
    """Finds the coloured rectangles, like a person detector would find people."""
    active = "fake"

    def __call__(self, image):
        boxes = []
        for c in COLS:
            m = cv2.inRange(image, np.array(c) - 40, np.array(c) + 40)
            ys, xs = np.nonzero(m)
            if len(xs) > 5:
                boxes.append([xs.min(), ys.min(), xs.max() + 1, ys.max() + 1])
        boxes = np.array(boxes, float).reshape(-1, 4)
        return boxes, np.zeros((len(boxes), 17, 2)), np.zeros((len(boxes), 17))


def test_pipeline_end_to_end(video, tmp_path, monkeypatch):
    monkeypatch.setattr(detect, "Detector", lambda *a, **k: FakeDetector())
    out = tmp_path / "analysis"
    names = ["far_left_corner", "far_right_corner", "near_left_corner", "near_right_corner", "net_left", "net_right"]
    pts = {n: apply_h(H_M2PX, np.array([LANDMARKS[n]]))[0].tolist() for n in names}
    (tmp_path / "pts.json").write_text(json.dumps(pts))
    v = str(video)
    cli.main(["calibrate", v, "--out", str(out), "--time", "1", "--points", str(tmp_path / "pts.json")])
    cli.main(["track", v, "--out", str(out)])
    cli.main(["label", v, "--out", str(out), "--me", "1", "--partner", "2"])
    cli.main(["stats", v, "--out", str(out), "--match-id", "m-123"])
    cli.main(["annotate", v, "--out", str(out), "--duration", "3"])

    summary = json.loads((out / "analysis.json").read_text())
    assert summary["matchId"] == "m-123"
    me = summary["players"][0]
    assert me["role"] == "me" and me["name"] == "Me"
    # Ground truth for player 1 over the analysed samples.
    t = np.arange(0, 8, 0.1)
    truth = np.array([paths(ti)[0] for ti in t])
    true_dist = np.sqrt((np.diff(truth, axis=0) ** 2).sum(axis=1)).sum()
    assert abs(me["stats"]["distanceMetres"] - true_dist) / true_dist < 0.2
    assert me["stats"]["zones"]["netPct"] == 0  # stays 2-4 m from the near baseline
    assert me["stats"]["nearSidePct"] == 100
    assert summary["players"][2]["stats"]["nearSidePct"] == 0
    for f in ("players.jpg", "tracks.csv", "annotated.mp4", "calibration_check.jpg", "heatmap_1_Me.png"):
        assert (out / f).exists(), f
    cap = cv2.VideoCapture(str(out / "annotated.mp4"))
    assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) > 60


def rally_paths(t):
    # Players stand still except during a rally from 4 s to 12 s, when they move about quickly.
    m = 1.0 if 4 <= t <= 12 else 0.0
    w = 2.5 * t
    return np.array([
        [2.5 + m * 1.2 * np.sin(w), 2.5 + m * 0.8 * np.cos(w)],
        [7.5 + m * 1.2 * np.sin(w + 1), 2.5 + m * 0.8 * np.sin(w)],
        [2.5 + m * 1.2 * np.cos(w), 17.5 + m * 0.8 * np.sin(w)],
        [7.5 - m * 1.2 * np.sin(w), 17.5 - m * 0.8 * np.cos(w)],
    ])


@pytest.mark.skipif(__import__("shutil").which("ffmpeg") is None, reason="needs ffmpeg")
def test_batch_folder_like_google_drive(tmp_path, monkeypatch):
    import subprocess

    from courtlog_video.rallies import AUDIO_RATE

    monkeypatch.setattr(detect, "Detector", lambda *a, **k: FakeDetector())
    folder = tmp_path / "CourtLog"
    folder.mkdir()
    silent = tmp_path / "silent.mp4"
    w = cv2.VideoWriter(str(silent), cv2.VideoWriter_fourcc(*"mp4v"), 30, (640, 360))
    for i in range(30 * 20):
        img = np.full((360, 640, 3), (90, 140, 60), np.uint8)
        for xy, c in zip(rally_paths(i / 30), COLS):
            x1, y1, x2, y2 = player_box(xy).astype(int)
            cv2.rectangle(img, (x1, y1), (x2, y2), c, -1)
        w.write(img)
    w.release()
    # Soundtrack: ball strikes every ~1.1 s during the rally, plus 2 strikes from "the next court" at 16-17 s.
    rng = np.random.default_rng(0)
    audio = rng.normal(0, 0.01, AUDIO_RATE * 20).astype(np.float32)
    for h in list(np.arange(4.5, 12, 1.1)) + [16.0, 16.9, 17.8]:
        i, n = int(h * AUDIO_RATE), int(0.015 * AUDIO_RATE)
        audio[i : i + n] += 0.6 * rng.normal(0, 1, n) * np.exp(-np.arange(n) / (0.003 * AUDIO_RATE))
    wav = tmp_path / "a.raw"
    (np.clip(audio, -1, 1) * 32767).astype(np.int16).tofile(wav)
    video = folder / "match.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(silent), "-f", "s16le", "-ar", str(AUDIO_RATE), "-ac", "1", "-i", str(wav),
                    "-c:v", "copy", "-c:a", "aac", "-shortest", str(video)], check=True)
    names = ["far_left_corner", "far_right_corner", "near_left_corner", "near_right_corner"]
    cal = {"app": "court-log-video-calibration", "version": 1, "video": {"fileName": "match.mp4", "width": 640, "height": 360},
           "points": {n: apply_h(H_M2PX, np.array([LANDMARKS[n]]))[0].tolist() for n in names}}
    (folder / "match.calibration.json").write_text(json.dumps(cal))
    (folder / "other.mp4").write_bytes(video.read_bytes())  # no calibration: must be skipped

    cli.main(["batch", str(folder)])

    out = folder / "results" / "match"
    s = json.loads((out / "analysis.json").read_text())
    assert len(s["rallies"]) == 1
    r = s["rallies"][0]
    assert 2.5 < r["start"] < 4.5 and 11.5 < r["end"] < 14
    assert len(r["hits"]) == 7
    assert len(s["shots"]) == 7
    assert [sh["side"] for sh in s["shots"]][:2] in (["near", "far"], ["far", "near"])
    assert all(p["thumbnail"].startswith("data:image/jpeg;base64,") for p in s["players"])
    assert "ralliesOnly" in s["players"][0]
    # Rally-only distance is close to the full distance: they only move during the rally.
    full, rally = s["players"][0]["stats"]["distanceMetres"], s["players"][0]["ralliesOnly"]["stats"]["distanceMetres"]
    assert rally > 0.8 * full
    assert (out / "match_rallies_only.mp4").exists() and s["ralliesVideo"]["segments"][0]["outStart"] == 0 and (out / "annotated.mp4").exists()
    assert not (folder / "results" / "other").exists()


@pytest.mark.skipif(__import__("shutil").which("ffmpeg") is None, reason="needs ffmpeg")
def test_second_step_report_and_highlights_even_without_original(tmp_path, monkeypatch):
    pytest.importorskip("matplotlib")
    test_batch_folder_like_google_drive(tmp_path, monkeypatch)
    folder = tmp_path / "CourtLog"
    out = folder / "results" / "match"
    assert (out / "match_report.pdf").exists()  # first run already makes a report with generic names
    s = json.loads((out / "analysis.json").read_text())
    app = {"app": "court-log-video-app-data", "version": 1, "video": {"fileName": "match.mp4", "fingerprint": s["video"]["fingerprint"]},
           "meId": 1, "partnerId": 2, "match": {"date": "2026-12-19", "setsPlayed": 3, "setsWon": 2, "partner": "Sam"},
           "points": [{"rallyIndex": 0, "start": s["rallies"][0]["start"], "end": s["rallies"][0]["end"], "outcome": "won", "ending": "winner", "lastShotBy": 1, "starred": True}]}
    (folder / "match.courtlog-app.json").write_text(json.dumps(app))
    (folder / "match.mp4").unlink()  # you deleted the original to save space
    (folder / "other.mp4").unlink()
    before = (out / "match_report.pdf").stat().st_mtime
    import os, time

    time.sleep(0.05)
    os.utime(folder / "match.courtlog-app.json")
    cli.main(["batch", str(folder)])
    assert (out / "match_report.pdf").stat().st_mtime > before
    assert (out / "match_report.pdf").read_bytes()[:4] == b"%PDF"
    clips = sorted((out / "highlights").glob("highlight_point001_*.mp4"))
    assert len(clips) == 1 and (out / "highlights" / "highlights_reel.mp4").exists()
    cap = cv2.VideoCapture(str(clips[0]))
    n = cap.get(cv2.CAP_PROP_FRAME_COUNT) / (cap.get(cv2.CAP_PROP_FPS) or 30)
    r = s["rallies"][0]
    assert abs(n - (r["end"] - r["start"])) < 1.0
