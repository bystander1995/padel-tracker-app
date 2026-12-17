import numpy as np

from courtlog_video.shots import L_HIP, L_WR, NOSE, R_HIP, R_WR, classify, detect_shots
from courtlog_video.tracking import Tracks


def make_tracks(n=100, dt=0.1):
    t = np.arange(n) * dt
    xy = np.zeros((n, 4, 2))
    xy[:, 0] = [3, 1.5]   # near left, deep
    xy[:, 1] = [7, 7.0]   # near right, at the net
    xy[:, 2] = [3, 18.5]  # far left, deep
    xy[:, 3] = [7, 13.0]  # far right, at the net
    boxes = np.zeros((n, 4, 4))
    kpts = np.zeros((n, 4, 17, 2))
    ks = np.full((n, 4, 17), 0.9)
    for s, cx in enumerate([300, 700, 400, 650]):
        boxes[:, s] = [cx - 40, 200, cx + 40, 400]
        kpts[:, s, NOSE] = [cx, 215]
        kpts[:, s, L_HIP] = [cx - 15, 300]
        kpts[:, s, R_HIP] = [cx + 15, 300]
        kpts[:, s, L_WR] = [cx - 25, 290]
        kpts[:, s, R_WR] = [cx + 25, 290]
    return Tracks(t=t, xy=xy, det=np.zeros((n, 4), int), boxes=boxes, kpts=kpts, kscore=ks)


def swing(tr, s, th, wrist=R_WR, dx=60):
    i = int(round(th / 0.1))
    tr.kpts[i - 1, s, wrist, 0] -= dx
    tr.kpts[i, s, wrist, 0] += dx


def test_hitters_alternate_and_follow_wrist_motion():
    tr = make_tracks()
    hits = [1.0, 2.0, 3.0, 4.0]
    for th, s in zip(hits, [0, 2, 1, 3]):  # near-left serves, far-left returns, near-right volleys, far-right
        swing(tr, s, th)
    shots = detect_shots(tr, [{"start": 0, "end": 5, "hits": hits}])
    assert [sh.player for sh in shots] == [0, 2, 1, 3]
    assert [sh.side for sh in shots] == [0, 1, 0, 1]
    assert shots[0].type == "serve" and shots[0].first_of_rally
    assert shots[2].type == "volley" and shots[-1].last_of_rally


def test_forehand_backhand_depends_on_side_facing_and_hand():
    tr = make_tracks()
    i = 20
    # Near-side deep player (back to camera), right wrist on image right of hips = their right = forehand.
    assert classify(tr, tr.t[i], 0, False)[0] == "forehand"
    tr.kpts[i, 0, R_WR, 0] = 250  # racket wrist across the body
    assert classify(tr, tr.t[i], 0, False)[0] == "backhand"
    assert classify(tr, tr.t[i], 0, False, right_handed=False)[0] == "forehand"
    # Far-side player faces the camera: image right is their left.
    assert classify(tr, tr.t[i], 2, False)[0] == "backhand"


def test_overhead_shots():
    tr = make_tracks()
    i = 30
    for s in (0, 1):
        tr.kpts[i, s, R_WR] = [tr.kpts[i, s, NOSE, 0], 180]  # wrist above the head
    assert classify(tr, tr.t[i], 0, False)[0] == "bandeja/vibora"  # deep
    assert classify(tr, tr.t[i], 1, False)[0] == "smash"  # near the net


def test_lob_from_ball_track():
    tr = make_tracks()
    th = tr.t[40]
    after = [(th, 500.0, 600.0), (th + 0.3, 500.0, 400.0), (th + 0.6, 500.0, 250.0)]
    assert classify(tr, th, 0, False, ball_after=after, frame_h=1080)[0] == "lob"
