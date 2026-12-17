import numpy as np

from courtlog_video.tracking import FrameDetections, apply_swaps, find_changeovers, track

SHIRTS = np.eye(4)  # four distinct 4-bin "colour histograms"


def make_frames(paths, t, dropout=None, extra=None, shuffle=True, seed=0):
    rng = np.random.default_rng(seed)
    frames = []
    for i, ti in enumerate(t):
        feet, apps = [], []
        for p in range(4):
            if dropout is not None and dropout(i, p):
                continue
            feet.append(paths[p](ti))
            apps.append(SHIRTS[p])
        if extra is not None:
            for e in extra(ti):
                feet.append(e)
                apps.append(np.full(4, 0.25))
        feet, apps = np.array(feet).reshape(-1, 2), np.array(apps).reshape(-1, 4)
        order = rng.permutation(len(feet)) if shuffle else np.arange(len(feet))
        boxes = np.zeros((len(feet), 4))
        frames.append(FrameDetections(t=ti, feet=feet[order], boxes=boxes, appearance=apps[order]))
    return frames


def paths_basic():
    return [
        lambda t: (2.5 + np.sin(t), 3 + 0.5 * np.cos(t)),
        lambda t: (7.5 + np.sin(t * 1.3), 3 + 0.5 * np.sin(t)),
        lambda t: (2.5 + np.cos(t), 17 + 0.5 * np.sin(t)),
        lambda t: (7.5 - np.sin(t), 17 - 0.5 * np.cos(t)),
    ]


def test_ids_stay_stable_with_shuffled_detections_and_dropouts():
    t = np.arange(0, 60, 0.1)
    paths = paths_basic()
    frames = make_frames(paths, t, dropout=lambda i, p: (i * 7 + p * 3) % 11 == 0)
    tr = track(frames)
    for p in range(4):
        seen = ~np.isnan(tr.xy[:, p, 0])
        expect = np.array([paths[p](ti) for ti in t])
        assert seen.mean() > 0.85
        assert np.allclose(tr.xy[seen, p], expect[seen])


def test_reflections_and_spectators_are_ignored():
    t = np.arange(0, 20, 0.1)
    paths = paths_basic()
    frames = make_frames(paths, t, extra=lambda ti: [(-4.0, 5.0), (12.5, 15.0), (5.0, 24.0)])
    tr = track(frames)
    for p in range(4):
        expect = np.array([paths[p](ti) for ti in t])
        assert np.allclose(tr.xy[:, p], expect)


def test_ids_survive_two_players_crossing_on_same_side():
    # Near pair swap sides (left/right) by running past each other; appearance keeps them apart.
    t = np.arange(0, 20, 0.1)
    paths = paths_basic()
    paths[0] = lambda t: (2.0 + 6.0 * min(max((t - 5) / 5, 0), 1), 3.0)
    paths[1] = lambda t: (8.0 - 6.0 * min(max((t - 5) / 5, 0), 1), 3.3)
    tr = track(make_frames(paths, t))
    for p in range(4):
        expect = np.array([paths[p](ti) for ti in t])
        assert np.allclose(tr.xy[:, p], expect)


def changeover_paths():
    # Everyone walks to the other end between t=30 and t=50, along the side walls.
    def walk(x, y0, y1, t0):
        return lambda t: (x, y0 + (y1 - y0) * min(max((t - t0) / 15, 0), 1))

    return [walk(1.0, 3, 17, 30), walk(9.0, 3, 17, 33), walk(1.5, 17, 3, 31), walk(8.5, 17, 3, 35)]


def test_changeover_detected_and_ids_kept():
    t = np.arange(0, 80, 0.1)
    paths = changeover_paths()
    tr = track(make_frames(paths, t))
    for p in range(4):
        expect = np.array([paths[p](ti) for ti in t])
        assert np.allclose(tr.xy[:, p], expect)
    ev = find_changeovers(tr)
    assert len(ev) == 1 and ev[0]["players"] == [0, 1, 2, 3]
    assert 35 < ev[0]["start"] < 45


def test_quick_run_round_the_net_is_not_a_changeover():
    t = np.arange(0, 30, 0.1)
    paths = paths_basic()
    paths[0] = lambda t: (2.5, 11.0 if 10 <= t < 12 else 3.0)
    ev = find_changeovers(track(make_frames(paths, t)))
    assert ev == []


def test_manual_swap():
    t = np.arange(0, 10, 0.5)
    tr = track(make_frames(paths_basic(), t))
    sw = apply_swaps(tr, [{"t": 5.0, "a": 0, "b": 2}])
    before, after = t < 5, t >= 5
    assert np.allclose(sw.xy[before, 0], tr.xy[before, 0])
    assert np.allclose(sw.xy[after, 0], tr.xy[after, 2])
    assert np.allclose(sw.xy[after, 2], tr.xy[after, 0])
