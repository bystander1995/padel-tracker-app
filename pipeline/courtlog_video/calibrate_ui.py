"""Click-the-court calibration window (OpenCV). Runs on your own screen; nothing leaves the PC."""
from __future__ import annotations

import cv2
import numpy as np

from .court import LANDMARKS, Calibration, CalibrationError
from .render import calibration_check

HELP = "Click the point named at the top.  S = skip (can't see it)  U = undo  ENTER = done (4+ points)  ESC = cancel"


def click_calibration(frame: np.ndarray, max_w: int = 1600) -> Calibration | None:
    H, W = frame.shape[:2]
    k = min(1.0, max_w / W)
    names = list(LANDMARKS)
    win = "Court Log calibration"
    while True:
        points: dict[str, tuple[float, float]] = {}
        order: list[str] = []
        idx = [0]
        clicked: list[tuple[float, float] | None] = [None]

        def on_mouse(ev, x, y, *_):
            if ev == cv2.EVENT_LBUTTONDOWN:
                clicked[0] = (x / k, y / k)

        cv2.namedWindow(win, cv2.WINDOW_AUTOSIZE)
        cv2.setMouseCallback(win, on_mouse)
        while idx[0] < len(names):
            view = cv2.resize(frame, (int(W * k), int(H * k)))
            for n, (x, y) in points.items():
                cv2.circle(view, (int(x * k), int(y * k)), 6, (0, 0, 255), 2)
                cv2.putText(view, n, (int(x * k) + 8, int(y * k) - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 0, 255), 1)
            cv2.rectangle(view, (0, 0), (view.shape[1], 56), (0, 0, 0), -1)
            cv2.putText(view, f"Click: {names[idx[0]].replace('_', ' ')}   ({len(points)} placed)", (10, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 255), 2)
            cv2.putText(view, HELP, (10, 46), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1)
            cv2.imshow(win, view)
            key = cv2.waitKey(30) & 0xFF
            if clicked[0] is not None:
                points[names[idx[0]]] = clicked[0]
                order.append(names[idx[0]])
                clicked[0] = None
                idx[0] += 1
            elif key in (ord("s"), ord("S")):
                idx[0] += 1
            elif key in (ord("u"), ord("U")) and order:
                last = order.pop()
                points.pop(last)
                idx[0] = names.index(last)
            elif key in (13, 10) and len(points) >= 4:
                break
            elif key == 27:
                cv2.destroyWindow(win)
                return None
        if len(points) < 4:
            print("Need at least 4 points; starting again.")
            continue
        try:
            cal = Calibration(image_size=(W, H), points=points)
        except CalibrationError as e:
            print(f"Calibration failed: {e}. Starting again.")
            continue
        check = cv2.resize(calibration_check(frame, cal), (int(W * k), int(H * k)))
        cv2.putText(check, "Do the yellow lines sit on the court lines?  Y = accept   R = redo", (10, check.shape[0] - 16), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 255), 2)
        cv2.imshow(win, check)
        while True:
            key = cv2.waitKey(0) & 0xFF
            if key in (ord("y"), ord("Y"), 13):
                cv2.destroyWindow(win)
                return cal
            if key in (ord("r"), ord("R")):
                break
            if key == 27:
                cv2.destroyWindow(win)
                return None
