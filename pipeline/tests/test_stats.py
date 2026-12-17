import numpy as np

from courtlog_video.stats import distance_m, fill_gaps, fold_to_own_half, heatmap, player_stats, smooth, zone_of


def test_distance_straight_line():
    t = np.arange(0, 10.01, 0.1)
    xy = np.stack([np.full_like(t, 5.0), 1.0 + 0.5 * t], axis=1)  # 0.5 m/s for 10 s
    assert abs(distance_m(t, xy) - 5.0) <= 0.2  # at most one min_step short at the end


def test_distance_skips_teleports_and_gaps():
    t = np.arange(0, 1.01, 0.1)
    xy = np.stack([np.zeros_like(t), np.linspace(0, 3, len(t))], axis=1)  # 3 m/s
    xy[5] = [9, 9]  # one bad detection: impossible jump out and back
    assert distance_m(t, xy) < 3.0
    xy2 = np.stack([np.zeros_like(t), np.linspace(0, 3, len(t))], axis=1)
    xy2[5] = np.nan
    assert abs(distance_m(t, xy2) - 2.4) < 1e-9  # the two steps touching the gap are not counted


def test_standing_still_with_jitter_adds_almost_nothing():
    rng = np.random.default_rng(3)
    t = np.arange(0, 60, 0.1)
    xy = np.array([3.0, 2.0]) + rng.normal(0, 0.1, (len(t), 2))
    assert distance_m(t, xy, min_step=0) > 15  # raw jitter would add up to a lot
    assert distance_m(t, smooth(t, xy)) < 2.0


def test_fill_gaps_interpolates_short_gaps_only():
    t = np.arange(0, 5.01, 0.5)
    xy = np.stack([t, t], axis=1).astype(float)
    xy[2] = np.nan  # 1 s gap (t=0.5 -> 1.5): filled
    xy[5:9] = np.nan  # 2.5 s gap: left
    out = fill_gaps(t, xy)
    assert np.allclose(out[2], [1.0, 1.0])
    assert np.isnan(out[5:9]).all()


def test_smoothing_reduces_jitter_but_keeps_straight_path():
    rng = np.random.default_rng(0)
    t = np.arange(0, 60, 0.1)
    # Side-to-side shuffling plus drifting forward and back, like a padel player.
    true = np.stack([5 + 1.5 * np.sin(np.pi * t), 4 + np.sin(0.8 * t)], axis=1)
    noisy = true + rng.normal(0, 0.15, true.shape)
    sm = smooth(t, noisy)
    assert np.abs(sm - true).mean() < np.abs(noisy - true).mean() * 0.6
    d_true = distance_m(t, true, min_step=0)
    assert abs(distance_m(t, sm) - d_true) / d_true < 0.1


def test_zones():
    y = np.array([9.0, 6.0, 5.0, 3.5, 2.0, 11.0, 15.0, 18.0, np.nan])
    #            net  net  trans trans back net  trans back unknown
    assert zone_of(y).tolist() == [0, 0, 1, 1, 2, 0, 1, 2, -1]


def test_fold_to_own_half():
    xy = np.array([[2.0, 3.0], [2.0, 17.0], [8.0, 12.0]])
    assert np.allclose(fold_to_own_half(xy), [[2, 3], [8, 3], [2, 8]])


def test_heatmap_sums_to_one_and_lands_in_right_cell():
    xy = np.array([[0.2, 0.2]] * 3 + [[9.8, 9.8]])
    h = heatmap(xy, cell_m=0.5)
    assert h.shape == (20, 20)
    assert abs(h.sum() - 1) < 1e-9
    assert h[0, 0] == 0.75 and h[19, 19] == 0.25
    # A far-side point at the far baseline-left (from the player's view) folds to the same cell.
    assert heatmap(np.array([[9.8, 19.8]]))[0, 0] == 1.0


def test_player_stats_percentages_and_average():
    t = np.arange(0, 60, 0.1)
    y = np.where(t < 30, 8.0, 2.0)  # 30 s at the net, 30 s at the back
    xy = np.stack([np.full_like(t, 3.0), y], axis=1)
    st, _ = player_stats(t, xy)
    assert abs(st.net_pct - 50) < 2 and abs(st.back_pct - 50) < 2
    assert abs(st.observed_s - 60) < 0.2
    assert abs(st.avg_x - 3.0) < 1e-6 and abs(st.avg_y - 5.0) < 0.2
    assert st.near_side_pct == 100.0
