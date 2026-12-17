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
