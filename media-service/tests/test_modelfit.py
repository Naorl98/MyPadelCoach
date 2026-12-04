"""Automatic calibration from a partial view of the court.

The pictures are rendered here from a known camera (no footage is used), so the true floor position of
every pixel is known and the fitted calibration can be compared with it.
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from padelcv import modelfit as mf  # noqa: E402
from padelcv.calibration import Calibration  # noqa: E402

W, H = 910, 512


def camera(x=5.1, y=19.8, z=4.1, aim=(5.0, 12.5), f=0.5, k1=0.33, roll=-0.01):
    dx, dy = aim[0] - x, aim[1] - y
    return np.array([x, y, z, np.arctan2(dx, -dy), np.arctan2(z, np.hypot(dx, dy)), roll, f, k1, 0.0, 0.0])


def render(theta, far_service=3.05, tape=True, seed=0):
    """A court seen by `theta`: coloured floor, grey surroundings, white painted lines, the net."""
    rng = np.random.default_rng(seed)
    cal = Calibration((W, H), float(theta[7]), mf.homography(theta, (W, H)).tolist(), "truth", 0, 1, (0, 20), True, [])
    ys, xs = np.mgrid[0:H, 0:W]
    c = cal.image_to_court(np.c_[xs.ravel(), ys.ravel()].astype(float))
    X, Y = c[:, 0].reshape(H, W), c[:, 1].reshape(H, W)
    # pixels above the horizon map to nonsense: only keep those whose floor point is in front of the camera
    back = cal.court_to_image(np.c_[X.ravel(), Y.ravel()])
    sane = (np.abs(back[:, 0].reshape(H, W) - xs) < 1.5) & (np.abs(back[:, 1].reshape(H, W) - ys) < 1.5)
    inside = sane & (X >= 0) & (X <= 10) & (Y >= 0) & (Y <= 20)
    img = np.full((H, W, 3), (120, 118, 112), np.uint8)
    img[inside] = (40, 60, 205)  # red court (BGR)
    # painted lines are 5 cm wide; far from the camera that is less than a pixel, where a real lens still leaves a faint line
    hy = np.maximum(0.035, 0.6 * np.abs(np.gradient(Y, axis=0)))
    hx = np.maximum(0.035, 0.6 * np.abs(np.gradient(X, axis=1)))
    line = inside & ((np.abs(Y - 16.95) < hy) | (np.abs(Y - far_service) < hy) | ((np.abs(X - 5) < hx) & (Y > far_service) & (Y < 16.95)))
    img[line] = (245, 245, 245)
    # the net: a dark mesh band from the floor line up to the tape, drawn from its 3-D shape
    nx = np.linspace(0, 10, 60)
    top, _ = mf.project(theta, np.c_[nx, np.full(60, 10.0), 0.88 + 0.04 * np.abs(nx - 5) / 5], (W, H))
    bot, _ = mf.project(theta, np.c_[nx, np.full(60, 10.0), np.zeros(60)], (W, H))
    cv2.fillPoly(img, [np.r_[top, bot[::-1]].astype(np.int32)], (30, 40, 120))
    if tape:
        cv2.polylines(img, [top.astype(np.int32)], False, (235, 235, 235), 2, cv2.LINE_AA)
    img = cv2.GaussianBlur(img, (0, 0), 0.8)
    return np.clip(img.astype(float) + rng.normal(0, 3, img.shape), 0, 255).astype(np.uint8), cal


def court_error(cal: Calibration, truth: Calibration) -> float:
    grid = np.array([[x, y] for x in (1, 3, 5, 7, 9) for y in (1, 3, 6, 9, 11, 13, 15, 17)], float)
    return float(np.linalg.norm(cal.image_to_court(truth.court_to_image(grid)) - grid, axis=1).max())


@pytest.mark.parametrize("name,theta", [
    ("behind_the_baseline", camera()),
    ("near_corner", camera(x=1.5, y=20.4, z=4.4, aim=(5.2, 12.5), f=0.45, k1=0.3)),
])
def test_partial_view_without_near_baseline_or_near_corners_is_calibrated(name, theta):
    img, truth = render(theta)
    # the regression this guards: the near baseline and both near corners are outside the frame
    for corner in ((0.0, 20.0), (10.0, 20.0), (5.0, 20.0)):
        x, y = truth.court_to_image(np.array([corner]))[0]
        back = truth.image_to_court(np.array([[x, y]]))[0]
        visible = 0 <= x < W and 0 <= y < H and abs(back[1] - 20) < 0.5
        assert not visible, f"{name}: the near baseline must be off-screen in this test"
    cal = mf.model_calibrate(img)
    assert cal.valid, cal.notes
    assert cal.method == "auto_model"
    assert cal.visible_y_range[1] < 19.5, "the calibration must report that the back of the near side is not in view"
    assert court_error(cal, truth) < 0.35, "floor positions across the court agree with the true camera"
    # validated on landmarks the fit never used
    assert cal.check["n"] >= 1 and cal.check["maxHoldOutM"] <= 0.4
    assert set(cal.check["features"]) == {"far_service_line", "net_top"}


def test_holdout_rejects_a_fit_that_its_own_evidence_cannot_expose():
    # A court whose far service line is painted about a metre from where a padel court has it. The fit does not look at
    # that line, so its own evidence (near service line, centre line, court edges) is satisfied; only the
    # independent check can tell that the projection does not describe this floor.
    img, _ = render(camera(), far_service=4.0)
    cal = mf.model_calibrate(img)
    assert not cal.valid
    assert cal.check["features"]["far_service_line"]["ok"] is False
    assert any("independent landmarks disagree" in n for n in cal.notes)


def test_no_court_in_the_picture_is_an_error_not_a_calibration():
    rng = np.random.default_rng(1)
    img = rng.integers(90, 130, (H, W, 3), dtype=np.uint8)
    with pytest.raises(mf.CalibrationError):
        mf.model_calibrate(img)


def test_a_camera_found_on_a_steady_part_is_the_same_camera_on_the_assembled_view():
    """A ball-following export slides a window over one picture: a court point seen at (x, y) in the window sits at
    (x + offset) in the assembled view. Without lens distortion the carried-over camera reproduces that exactly."""
    import numpy as np
    from padelcv.modelfit import ALL_PTS, carry_over, project
    theta = np.array([9.2, 18.7, 3.65, -0.36, 0.63, 0.02, 0.78, 0.0, 0.0, 0.0])
    size, canvas, offset = (512, 682), (1183, 682), (654.0, 0.0)
    a, ok_a = project(theta, ALL_PTS, size)
    b, ok_b = project(carry_over(theta, size, offset, canvas), ALL_PTS, canvas)
    assert (ok_a == ok_b).all() and ok_a.sum() > 50
    assert np.abs(b[ok_a] - (a[ok_a] + np.array(offset))).max() < 1e-6
