import numpy as np
import pytest

from courtlog_video.ball.data import heatmap_target, load_padeltracker_ball_json
from courtlog_video.ball.infer import clean_track, direction_changes, fuse_hits


def test_direction_changes_finds_turn():
    t = np.arange(0, 1, 1 / 30)
    x = np.where(t < 0.5, 100 + 1000 * t, 600 - 1000 * (t - 0.5))
    ball = np.stack([t, x, np.full_like(t, 300), np.ones_like(t)], axis=1)
    ev = direction_changes(ball)
    assert len(ev) == 1 and abs(ev[0, 0] - 0.5) < 0.04


def test_clean_track_drops_outlier():
    t = np.arange(10) / 30
    ball = np.stack([t, 100 + 10 * np.arange(10.0), np.full(10, 300.0), np.ones(10)], axis=1)
    ball[5, 1:3] = [1500, 900]
    assert len(clean_track(ball)) == 9


def test_fuse_hits():
    audio = np.array([1.0, 2.0])
    turns = np.array([[1.05, 0, 0], [1.5, 0, 0], [3.0, 0, 0]])
    near = lambda t, x, y: t != 1.5  # noqa: E731  (1.5 is a bounce far from players)
    assert fuse_hits(audio, turns, near) == [1.0, 2.0, 3.0]


def test_heatmap_target_peak():
    h = heatmap_target((100.0, 50.0))
    assert h.argmax() == 50 * h.shape[1] + 100 and h.max() == pytest.approx(1.0)
    assert heatmap_target(None).max() == 0


def test_padeltracker_json(tmp_path):
    j = {"images": [{"id": 1, "file_name": "frame_000001.PNG"}, {"id": 2, "file_name": "frame_000002.PNG"}],
         "categories": [{"id": 1, "name": "ball"}],
         "annotations": [{"image_id": 1, "category_id": 1, "bbox": [10, 20, 4, 6]}]}
    p = tmp_path / "ball.json"
    import json

    p.write_text(json.dumps(j))
    lab = load_padeltracker_ball_json(p)
    assert lab == {"frame_000001.PNG": (12.0, 23.0), "frame_000002.PNG": None}


def test_tiny_training_run_and_onnx_export(tmp_path):
    torch = pytest.importorskip("torch")
    pytest.importorskip("onnx")
    import cv2

    from courtlog_video.ball.train import train

    frames = tmp_path / "frames"
    frames.mkdir()
    rows = ["frame,x,y,visible"]
    for i in range(24):
        img = np.full((180, 320, 3), 60, np.uint8)
        x, y = 40 + 10 * i, 90
        cv2.circle(img, (x, y), 3, (255, 255, 255), -1)
        name = f"frame_{i:06d}.png"
        cv2.imwrite(str(frames / name), img)
        rows.append(f"{name},{x},{y},1")
    (tmp_path / "labels.csv").write_text("\n".join(rows))
    onnx_path = train(frames, tmp_path / "labels.csv", tmp_path / "models", epochs=1, batch=4, width=4, device="cpu")
    assert onnx_path.exists()
    import onnxruntime as ort

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    out = sess.run(None, {"frames": np.zeros((1, 9, 288, 512), np.float32)})[0]
    assert out.shape == (1, 1, 288, 512)
