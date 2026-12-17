import numpy as np

from courtlog_video.rallies import AUDIO_RATE, detect_hits, movement_rallies, segment_rallies, team_speed


def synth_audio(hit_times, duration, rate=AUDIO_RATE, seed=0):
    rng = np.random.default_rng(seed)
    a = rng.normal(0, 0.01, int(duration * rate)).astype(np.float32)  # crowd / room noise
    # Low "voice" hum that should not count.
    tt = np.arange(len(a)) / rate
    a += 0.05 * np.sin(2 * np.pi * 220 * tt) * (np.sin(2 * np.pi * 0.2 * tt) > 0.5)
    for h in hit_times:
        i = int(h * rate)
        n = int(0.015 * rate)
        a[i : i + n] += 0.6 * rng.normal(0, 1, n) * np.exp(-np.arange(n) / (0.003 * rate))
    return a


def test_detect_hits_finds_strikes_not_hum():
    hits = [2.0, 3.1, 4.4, 5.3, 12.0, 13.2]
    found, _ = detect_hits(synth_audio(hits, 20), AUDIO_RATE)
    assert len(found) == len(hits)
    assert np.allclose(found, hits, atol=0.03)


def test_segment_rallies_groups_and_rejects_next_court():
    t = np.arange(0, 60, 0.1)
    speed = np.where((t > 4) & (t < 16), 2.0, 0.3)  # players move during the first rally only
    hits = np.array([5, 6.2, 7.5, 9, 10.5, 12, 14.8,   # rally 1 (7 hits)
                     30, 31.5, 33,                      # sounds while nobody here moves: next court
                     45, 46])                           # only 2 hits: not a rally
    r = segment_rallies(hits, t, speed, 60)
    assert len(r) == 1
    assert r[0].start == 3.5 and abs(r[0].end - 16.3) < 1e-9
    assert len(r[0].hits) == 7


def test_movement_only_fallback():
    t = np.arange(0, 60, 0.1)
    speed = np.where((t > 10) & (t < 20), 2.0, 0.2)
    r = segment_rallies(np.zeros(0), t, speed, 60)
    assert len(r) == 1 and r[0].source == "movement"
    assert 8.5 < r[0].start < 10.5 and 19.5 < r[0].end < 21.5
    assert movement_rallies(t, np.full_like(t, 0.3), 60) == []


def test_team_speed():
    t = np.arange(0, 2, 0.5)
    xy = np.zeros((4, 4, 2))
    xy[:, 0, 0] = [0, 1, 2, 3]  # player 1 at 2 m/s, others still
    v = team_speed(t, xy)
    assert np.isnan(v[0]) and np.allclose(v[1:], 0.5)
