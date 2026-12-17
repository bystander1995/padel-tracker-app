import numpy as np
import pytest

from courtlog_video.court import LANDMARKS, Calibration, CalibrationError, apply_h, fit_homography, in_court


def camera_h():
    """A plausible perspective view of the court from behind the near baseline (metres -> pixels)."""
    return np.array([[90.0, -25.0, 480.0], [0.0, -30.0, 900.0], [0.0, -0.028, 1.0]])


def project(points_m):
    return apply_h(camera_h(), np.array(points_m))


def test_exact_four_corners_round_trip():
    names = ["far_left_corner", "far_right_corner", "near_left_corner", "near_right_corner"]
    px = project([LANDMARKS[n] for n in names])
    cal = Calibration(image_size=(1920, 1080), points=dict(zip(names, map(tuple, px))))
    assert cal.reprojection_error_px() < 1e-6
    # Any court point maps there and back.
    pts = np.array([[5, 10], [2.5, 3.05], [9.9, 19.9], [0.1, 0.1]])
    assert np.allclose(cal.to_court(project(pts)), pts, atol=1e-6)
    assert np.allclose(cal.to_pixels(pts), project(pts), atol=1e-6)


def test_identity_homography():
    pts = np.array([[0, 0], [10, 0], [10, 20], [0, 20]], float)
    h = fit_homography(pts, pts)
    assert np.allclose(h, np.eye(3), atol=1e-9)


def test_more_points_with_noise_is_better_than_four():
    rng = np.random.default_rng(1)
    names = list(LANDMARKS)
    px_true = project([LANDMARKS[n] for n in names])
    noisy = px_true + rng.normal(0, 2.0, px_true.shape)
    test_pts = np.array([[x, y] for x in np.linspace(0, 10, 6) for y in np.linspace(0, 20, 11)])

    def err(names_used):
        idx = [names.index(n) for n in names_used]
        cal = Calibration(image_size=(1920, 1080), points={names[i]: tuple(noisy[i]) for i in idx})
        return np.abs(cal.to_court(project(test_pts)) - test_pts).max()

    four = err(["far_left_corner", "far_right_corner", "near_service_left", "near_service_right"])
    many = err(names)
    assert many < four
    assert many < 0.15  # metres


def test_rejects_too_few_or_collinear_points():
    with pytest.raises(CalibrationError):
        fit_homography(np.zeros((3, 2)), np.zeros((3, 2)))
    line = np.array([[0, 0], [1, 1], [2, 2], [3, 3]], float)
    with pytest.raises(CalibrationError):
        fit_homography(line, np.array([[0, 0], [10, 0], [10, 20], [0, 20]], float))


def test_unknown_landmark_rejected():
    with pytest.raises(CalibrationError):
        Calibration(image_size=(10, 10), points={"bogus": (1, 2), "a": (1, 1), "b": (2, 2), "c": (3, 3)})


def test_json_round_trip():
    names = ["far_left_corner", "far_right_corner", "near_left_corner", "near_right_corner", "net_centre"]
    px = project([LANDMARKS[n] for n in names])
    cal = Calibration(image_size=(1920, 1080), points=dict(zip(names, map(tuple, px))))
    again = Calibration.from_json(cal.to_json())
    assert np.allclose(again.h, cal.h)


def test_in_court_margin():
    pts = np.array([[-0.5, 5], [5, 5], [10.4, 21], [12, 10]])
    assert in_court(pts).tolist() == [False, True, False, False]
    assert in_court(pts, margin=1.5).tolist() == [True, True, True, False]
