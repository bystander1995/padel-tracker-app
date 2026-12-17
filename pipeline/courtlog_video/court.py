"""Padel court geometry and the pixel <-> court-metre homography.

Court coordinates (metres), seen from the camera behind the NEAR baseline:
    x: 0 (left side wall) .. 10 (right side wall)
    y: 0 (near baseline)  .. 20 (far baseline); the net is at y = 10.
Service lines are 6.95 m from the net (y = 3.05 and y = 16.95).
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

COURT_WIDTH = 10.0
COURT_LENGTH = 20.0
NET_Y = 10.0
SERVICE_FROM_NET = 6.95
NEAR_SERVICE_Y = NET_Y - SERVICE_FROM_NET  # 3.05
FAR_SERVICE_Y = NET_Y + SERVICE_FROM_NET  # 16.95

# Points on the ground you can click during calibration. Order = order the tool asks for them.
LANDMARKS: dict[str, tuple[float, float]] = {
    "far_left_corner": (0.0, COURT_LENGTH),
    "far_right_corner": (COURT_WIDTH, COURT_LENGTH),
    "near_left_corner": (0.0, 0.0),
    "near_right_corner": (COURT_WIDTH, 0.0),
    "far_service_left": (0.0, FAR_SERVICE_Y),
    "far_service_T": (COURT_WIDTH / 2, FAR_SERVICE_Y),
    "far_service_right": (COURT_WIDTH, FAR_SERVICE_Y),
    "net_left": (0.0, NET_Y),
    "net_centre": (COURT_WIDTH / 2, NET_Y),
    "net_right": (COURT_WIDTH, NET_Y),
    "near_service_left": (0.0, NEAR_SERVICE_Y),
    "near_service_T": (COURT_WIDTH / 2, NEAR_SERVICE_Y),
    "near_service_right": (COURT_WIDTH, NEAR_SERVICE_Y),
}

# Court lines as segments in court metres, for drawing overlays.
COURT_LINES: list[tuple[tuple[float, float], tuple[float, float]]] = [
    ((0, 0), (COURT_WIDTH, 0)),
    ((0, COURT_LENGTH), (COURT_WIDTH, COURT_LENGTH)),
    ((0, 0), (0, COURT_LENGTH)),
    ((COURT_WIDTH, 0), (COURT_WIDTH, COURT_LENGTH)),
    ((0, NET_Y), (COURT_WIDTH, NET_Y)),
    ((0, NEAR_SERVICE_Y), (COURT_WIDTH, NEAR_SERVICE_Y)),
    ((0, FAR_SERVICE_Y), (COURT_WIDTH, FAR_SERVICE_Y)),
    ((COURT_WIDTH / 2, NEAR_SERVICE_Y), (COURT_WIDTH / 2, FAR_SERVICE_Y)),
]


class CalibrationError(ValueError):
    pass


def fit_homography(image_pts: np.ndarray, court_pts: np.ndarray) -> np.ndarray:
    """Least-squares homography mapping image pixels -> court metres (normalised DLT).

    Needs >= 4 point pairs, not three or more on one line.
    """
    image_pts = np.asarray(image_pts, dtype=float).reshape(-1, 2)
    court_pts = np.asarray(court_pts, dtype=float).reshape(-1, 2)
    if len(image_pts) != len(court_pts):
        raise CalibrationError("Image and court point lists differ in length.")
    if len(image_pts) < 4:
        raise CalibrationError("At least 4 points are needed.")

    def normaliser(p: np.ndarray) -> np.ndarray:
        c = p.mean(axis=0)
        d = np.sqrt(((p - c) ** 2).sum(axis=1)).mean()
        s = np.sqrt(2) / d if d > 0 else 1.0
        return np.array([[s, 0, -s * c[0]], [0, s, -s * c[1]], [0, 0, 1]])

    ti, tc = normaliser(image_pts), normaliser(court_pts)
    a = apply_h(ti, image_pts)
    b = apply_h(tc, court_pts)
    rows = []
    for (x, y), (u, v) in zip(a, b):
        rows.append([-x, -y, -1, 0, 0, 0, u * x, u * y, u])
        rows.append([0, 0, 0, -x, -y, -1, v * x, v * y, v])
    _, s, vt = np.linalg.svd(np.asarray(rows))
    if len(image_pts) == 4 and s[-2] < 1e-9:
        raise CalibrationError("Points are degenerate (three or more on one line?).")
    hn = vt[-1].reshape(3, 3)
    h = np.linalg.inv(tc) @ hn @ ti
    if abs(h[2, 2]) < 1e-12:
        raise CalibrationError("Degenerate homography.")
    h = h / h[2, 2]
    if np.linalg.matrix_rank(h) < 3:
        raise CalibrationError("Degenerate homography (rank < 3).")
    return h


def apply_h(h: np.ndarray, pts: np.ndarray) -> np.ndarray:
    """Apply a 3x3 homography to an (N, 2) array of points."""
    pts = np.asarray(pts, dtype=float).reshape(-1, 2)
    ones = np.ones((len(pts), 1))
    p = np.hstack([pts, ones]) @ np.asarray(h, dtype=float).T
    return p[:, :2] / p[:, 2:3]


@dataclass
class Calibration:
    """Homography for one fixed camera position, plus the clicked points it came from."""

    image_size: tuple[int, int]  # (width, height)
    points: dict[str, tuple[float, float]]  # landmark name -> pixel (x, y)
    h: np.ndarray = field(init=False)  # pixels -> metres
    h_inv: np.ndarray = field(init=False)  # metres -> pixels

    def __post_init__(self) -> None:
        unknown = set(self.points) - set(LANDMARKS)
        if unknown:
            raise CalibrationError(f"Unknown landmarks: {sorted(unknown)}")
        names = list(self.points)
        img = np.array([self.points[n] for n in names])
        crt = np.array([LANDMARKS[n] for n in names])
        self.h = fit_homography(img, crt)
        self.h_inv = np.linalg.inv(self.h)

    def to_court(self, pixels: np.ndarray) -> np.ndarray:
        return apply_h(self.h, pixels)

    def to_pixels(self, metres: np.ndarray) -> np.ndarray:
        return apply_h(self.h_inv, metres)

    def reprojection_error_px(self) -> float:
        """Mean distance (pixels) between clicked points and where the fitted court puts them."""
        names = list(self.points)
        clicked = np.array([self.points[n] for n in names])
        predicted = self.to_pixels(np.array([LANDMARKS[n] for n in names]))
        return float(np.sqrt(((clicked - predicted) ** 2).sum(axis=1)).mean())

    def to_json(self) -> dict:
        return {
            "imageSize": list(self.image_size),
            "points": {k: list(v) for k, v in self.points.items()},
            "homography": self.h.tolist(),
            "reprojectionErrorPx": round(self.reprojection_error_px(), 3),
        }

    @classmethod
    def from_json(cls, d: dict) -> "Calibration":
        return cls(image_size=tuple(d["imageSize"]), points={k: tuple(v) for k, v in d["points"].items()})


def in_court(xy: np.ndarray, margin: float = 0.0) -> np.ndarray:
    """Boolean mask: which court points lie inside the court (plus a margin in metres)."""
    xy = np.asarray(xy, dtype=float).reshape(-1, 2)
    return (
        (xy[:, 0] >= -margin)
        & (xy[:, 0] <= COURT_WIDTH + margin)
        & (xy[:, 1] >= -margin)
        & (xy[:, 1] <= COURT_LENGTH + margin)
    )


def side_of_net(y: np.ndarray) -> np.ndarray:
    """0 = near half (camera end), 1 = far half."""
    return (np.asarray(y) >= NET_Y).astype(int)
