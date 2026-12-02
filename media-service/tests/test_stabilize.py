"""A crop window sliding over a fixed camera's picture is recognised and undone; other motion is not.

The frames are rendered here (no footage is used), so the true position of the window is known.
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from padelcv.stabilize import NotAPan, Pan, estimate  # noqa: E402
from test_modelfit import camera, render  # noqa: E402

FW, FH, N = 300, 512, 75


def scene() -> np.ndarray:
    img, _ = render(camera())
    rng = np.random.default_rng(3)
    # fence posts, signs and floor wear: the detail a real hall has and a flat rendering lacks
    for _ in range(260):
        x, y = int(rng.integers(5, img.shape[1] - 5)), int(rng.integers(5, img.shape[0] - 5))
        cv2.rectangle(img, (x, y), (x + int(rng.integers(2, 7)), y + int(rng.integers(2, 7))), [int(v) for v in rng.integers(20, 235, 3)], -1)
    return img


def window_x(i: int, span: int) -> int:
    return int(round(span / 2 * (1 - np.cos(2 * np.pi * i / N))))  # out and back, like a crop following play


def frames(img: np.ndarray, xs: list[int], logo: bool = True, zoom: float = 0.0):
    def gen():
        rng = np.random.default_rng(1)
        for i, x in enumerate(xs):
            f = img[:, x:x + FW].copy()
            if zoom:
                s = 1 + zoom * i
                f = cv2.resize(f, None, fx=s, fy=s)[:FH, :FW]
            # a person walking across the scene, and a logo that stays put in the frame
            px = 60 + 3 * i - x
            if 0 <= px < FW - 14:
                cv2.rectangle(f, (px, 300), (px + 14, 350), (20, 20, 20), -1)
            if logo:
                cv2.circle(f, (FW - 30, FH - 30), 18, (250, 250, 250), -1)
            yield i / 30, np.clip(f.astype(float) + rng.normal(0, 2, f.shape), 0, 255).astype(np.uint8)
    return gen


def test_sliding_crop_is_recovered_and_the_fixed_view_rebuilt():
    img = scene()
    span = img.shape[1] - FW - 40
    xs = [20 + window_x(i, span) for i in range(N)]
    pan, bg = estimate(frames(img, xs), 30, N)
    got = np.array(pan.offsets)[:, 0]
    truth = np.array(xs) - min(xs)
    assert np.abs(got - truth).max() <= 1.5
    assert abs(pan.canvas[0] - (FW + max(truth))) <= 2 and abs(pan.canvas[1] - FH) <= 1
    assert pan.stats["closure_px_median"] <= 1
    # the rebuilt view is the scene again: the walker and the logo are gone from it
    ref = img[:, min(xs):min(xs) + pan.canvas[0]][:, :bg.shape[1]]
    diff = np.abs(bg[:FH, :ref.shape[1]].astype(int) - ref.astype(int)).mean(axis=2)
    assert np.median(diff) < 6
    assert diff[FH - 48:FH - 12, 40:-40].mean() < 12  # where the logo passed over the scene
    # placing a frame puts it where it was filmed
    t = 20 / 30
    f = next(x for i, (_, x) in enumerate(frames(img, xs)()) if i == 20)
    placed = pan.place(f, t)
    ox, _ = pan.at(t)
    assert ox == got[20] and np.array_equal(placed[:FH, ox:ox + FW], f)
    assert Pan.from_dict(pan.to_dict()).offsets == pan.offsets


def test_a_steady_picture_is_left_alone():
    img = scene()
    with pytest.raises(NotAPan, match="does not pan"):
        estimate(frames(img, [100] * N, logo=False), 30, N)


def test_a_zooming_picture_is_not_treated_as_a_sliding_crop():
    img = scene()
    xs = [20 + 4 * i for i in range(N)]
    with pytest.raises(NotAPan):
        estimate(frames(img, xs, logo=False, zoom=0.004), 30, N)
