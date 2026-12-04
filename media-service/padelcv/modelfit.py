"""Automatic court calibration by fitting a camera model to what a fixed camera sees of the floor.

Works for cameras that see only part of the court (the near baseline and near corners may be out of
frame, the camera may sit off-centre): no corner and no complete outline is needed.

  fit      a pinhole camera with one radial distortion term (position, pan, tilt, roll, focal length, k1,
           and the offset of the optical axis from the picture centre - court-camera clips are often a crop
           of the sensor: 10 numbers) is searched so that
             * the near service line and the centre service line project onto painted-line pixels, and
             * the court outline (side walls, back walls) projects onto the edge of the court surface,
           in the background image (the median of many frames, so players do not hide the floor), and so
           that surface-edge pixels and painted-line pixels are explained by the projected court.
  hold-out two features are never shown to the fit: the far service line (painted, on the floor) and
           the top of the net (0.88-0.92 m above the floor, so it also tests camera height and depth).
           After the fit their predicted positions are compared with the image. A calibration is valid only
           when a hold-out feature can be measured and all measurable ones agree; the fit agreeing with
           its own evidence proves nothing.

The result is exported as the floor homography + k1 used everywhere else (calibration.Calibration).
"""
from __future__ import annotations

import cv2
import numpy as np
from scipy.optimize import minimize

from .calibration import (COURT_L, COURT_W, NET_Y, SERVICE_FAR, SERVICE_NEAR, Calibration, CalibrationError,
                          floor_dilated, floor_mask, line_mask)

NET_H_POST, NET_H_MID = 0.92, 0.88
# Every measurable hold-out feature must agree with the projection: within 0.6 m, or - far from the camera,
# where one pixel is a third of a metre - within 3 px and 1 m. Same bar as a calibration marked by hand.
HOLDOUT_MAX_M, HOLDOUT_FAR_M, HOLDOUT_FAR_PX = 0.6, 1.0, 3.0
MIN_HOLDOUT_FEATURES = 1
MIN_SUPPORT = 0.6


def _col(v, n):
    return np.full(n, float(v))


def _feature_points(step: float = 0.25):
    xs = np.arange(0, COURT_W + 1e-6, step)
    ys = np.arange(SERVICE_FAR, SERVICE_NEAR + 1e-6, step)
    yl = np.arange(0, COURT_L + 1e-6, step)
    z = np.zeros
    return [np.c_[xs, _col(SERVICE_NEAR, len(xs)), z(len(xs))],
            np.c_[_col(5, len(ys)), ys, z(len(ys))],
            np.c_[_col(0, len(yl)), yl, z(len(yl))],
            np.c_[_col(COURT_W, len(yl)), yl, z(len(yl))],
            np.c_[xs, _col(0, len(xs)), z(len(xs))],
            np.c_[xs, _col(COURT_L, len(xs)), z(len(xs))]]


FEATURES = _feature_points()
FEATURE_NAMES = ["near_service", "centre", "left_wall", "right_wall", "far_wall", "near_wall"]
PAINTED = [True, True, False, False, False, False]
ALL_PTS = np.concatenate(FEATURES)
FEAT_IDX = np.concatenate([np.full(len(f), i) for i, f in enumerate(FEATURES)])
IS_PAINTED = np.concatenate([np.full(len(f), p) for f, p in zip(FEATURES, PAINTED)])


def _axes(pan, tilt, roll):
    sp, cp, st, ct = np.sin(pan), np.cos(pan), np.sin(tilt), np.cos(tilt)
    fwd = np.stack([sp * ct, -cp * ct, -st], -1)
    right = np.stack([cp, sp, np.zeros_like(pan)], -1)
    down = -np.stack([sp * st, -cp * st, ct], -1)
    cr, sr = np.cos(roll)[..., None], np.sin(roll)[..., None]
    return right * cr + down * sr, -right * sr + down * cr, fwd


def project(theta: np.ndarray, pts: np.ndarray, size: tuple[int, int]):
    """theta (..., 10) = cx, cy, cz, pan, tilt, roll, f, k1, ox, oy; pts (N, 3). Returns pixels (..., N, 2), usable mask.

    ox, oy shift the optical axis (in units of the longer image side); the distortion stays centred on the picture,
    which is the convention of the exported homography + k1."""
    th = np.atleast_2d(theta)
    w, h = size
    n = float(max(w, h))
    right, down, fwd = _axes(th[:, 3], th[:, 4], th[:, 5])
    d = pts[None, :, :] - th[:, None, :3]
    zc = np.einsum("bnk,bk->bn", d, fwd)
    ok = zc > 0.3
    zs = np.where(ok, zc, 1.0)
    xu = th[:, 6:7] * np.einsum("bnk,bk->bn", d, right) / zs + th[:, 8:9]
    yu = th[:, 6:7] * np.einsum("bnk,bk->bn", d, down) / zs + th[:, 9:10]
    k1 = th[:, 7:8]
    xd, yd = xu.copy(), yu.copy()
    for _ in range(12):
        fac = 1 + k1 * (xd * xd + yd * yd)
        xd, yd = xu / fac, yu / fac
    # the fixed-point inverse is only meaningful while the distortion is monotonic
    ok &= (1 + 3 * k1 * (xd * xd + yd * yd)) > 0.2
    px = np.stack([xd * n + w / 2, yd * n + h / 2], -1)
    return (px, ok) if np.ndim(theta) > 1 else (px[0], ok[0])


def homography(theta: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    w, h = size
    n = float(max(w, h))
    right, down, fwd = (a[0] for a in _axes(*(np.array([v]) for v in theta[3:6])))
    R = np.stack([right, down, fwd])
    C = theta[:3]
    M = R @ np.array([[1, 0, -C[0]], [0, 1, -C[1]], [0, 0, -C[2]]], float)
    K = np.array([[n * theta[6], 0, w / 2 + n * theta[8]], [0, n * theta[6], h / 2 + n * theta[9]], [0, 0, 1]])
    H = K @ M
    return H / H[2, 2]


def _sample(rng, m):
    C = np.c_[rng.uniform(-1, 11, m), rng.uniform(16.5, 26, m), rng.uniform(2.5, 9, m)]
    aim = np.c_[rng.uniform(2.5, 7.5, m), rng.uniform(5, 15, m)]
    dx, dy = aim[:, 0] - C[:, 0], aim[:, 1] - C[:, 1]
    pan = np.arctan2(dx, -dy)
    tilt = np.arctan2(C[:, 2], np.hypot(dx, dy))
    roll = rng.uniform(-0.07, 0.07, m)
    f = rng.uniform(0.2, 0.9, m)
    k1 = rng.uniform(0.0, 0.6, m)
    return np.c_[C, pan, tilt, roll, f, k1, np.zeros(m), np.zeros(m)]


class _Evidence:
    def __init__(self, bg: np.ndarray):
        self.h, self.w = bg.shape[:2]
        self.size = (self.w, self.h)
        floor = floor_mask(bg)
        m = (line_mask(bg) & floor_dilated(floor)).astype(np.uint8)
        # painted lines are long and thin: drop compact blobs (logos, overlays, reflections)
        n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
        keep = np.zeros(n, bool)
        for i in range(1, n):
            ext = max(stats[i, cv2.CC_STAT_WIDTH], stats[i, cv2.CC_STAT_HEIGHT])
            fill = stats[i, cv2.CC_STAT_AREA] / max(1, stats[i, cv2.CC_STAT_WIDTH] * stats[i, cv2.CC_STAT_HEIGHT])
            keep[i] = ext >= 0.02 * self.w and (fill < 0.5 or ext >= 0.06 * self.w)
        self.mask = keep[lab].astype(np.uint8)
        if self.mask.sum() < 150:
            raise CalibrationError("no painted court lines found")
        self.dt = cv2.GaussianBlur(cv2.distanceTransform(1 - self.mask, cv2.DIST_L2, 3), (0, 0), 1.0)
        rng = np.random.default_rng(0)
        ys, xs = np.nonzero(self.mask)
        sel = rng.permutation(len(xs))[:700]
        self.mask_pts = np.c_[xs[sel], ys[sel]].astype(float)
        # edge of the court surface: outer contour of the surface mask, minus where the frame cuts it
        cs, _ = cv2.findContours(floor, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        c = max(cs, key=cv2.contourArea)[:, 0, :]
        c = c[(c[:, 0] > 3) & (c[:, 0] < self.w - 4) & (c[:, 1] > 3) & (c[:, 1] < self.h - 4)]
        if len(c) < 80:
            raise CalibrationError("the edge of the court surface is not visible")
        edge = np.ones((self.h, self.w), np.uint8)
        edge[c[:, 1], c[:, 0]] = 0
        self.dt_edge = cv2.GaussianBlur(cv2.distanceTransform(edge, cv2.DIST_L2, 3), (0, 0), 1.0)
        self.edge_pts = c[rng.permutation(len(c))[:500]].astype(float)

    def dt_at(self, px, edge):
        return np.where(edge, self._bil(self.dt_edge, px), self._bil(self.dt, px))

    def _bil(self, d, px):
        x = np.clip(px[..., 0], 0, self.w - 1.001)
        y = np.clip(px[..., 1], 0, self.h - 1.001)
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = x - x0, y - y0
        return (d[y0, x0] * (1 - fx) * (1 - fy) + d[y0, x0 + 1] * fx * (1 - fy)
                + d[y0 + 1, x0] * (1 - fx) * fy + d[y0 + 1, x0 + 1] * fx * fy)

    def inside(self, px, margin=2):
        return (px[..., 0] >= margin) & (px[..., 0] < self.w - margin) & (px[..., 1] >= margin) & (px[..., 1] < self.h - margin)


def _forward(ev: _Evidence, theta: np.ndarray, tau: float):
    """Mean truncated distance of the projected court features to their evidence (line pixels / surface edge)."""
    px, ok = project(theta, ALL_PTS, ev.size)
    vis = ok & ev.inside(px, 5)
    d = np.minimum(ev.dt_at(px, ~IS_PAINTED[None, :]), tau) / tau
    cost = np.zeros(len(px))
    weight = np.zeros(len(px))
    painted = np.zeros(len(px))
    walls = np.zeros(len(px))
    for i in range(len(FEATURES)):
        sel = FEAT_IDX == i
        v = vis[:, sel]
        cnt = v.sum(1)
        use = cnt >= 8  # at least 2 m of the feature in view
        cost += np.where(use, (d[:, sel] * v).sum(1), 0)
        weight += np.where(use, cnt, 0)
        if PAINTED[i]:
            painted += use & (cnt >= 0.4 * sel.sum())
        else:
            walls += use
    ok_fit = (painted >= 1) & (painted + walls >= 3) & (weight * 0.25 >= 20.0)
    return np.where(ok_fit, cost / np.maximum(weight, 1), 1.0)


def _court_of(theta, pts, size):
    w, h = size
    n = float(max(w, h))
    xn, yn = (pts[:, 0] - w / 2) / n, (pts[:, 1] - h / 2) / n
    fac = 1 + theta[7] * (xn * xn + yn * yn)
    u = np.c_[xn * fac * n + w / 2, yn * fac * n + h / 2]
    Hi = np.linalg.inv(homography(theta, size))
    q = np.c_[u, np.ones(len(u))] @ Hi.T
    return q[:, :2] / q[:, 2:3]


def _reverse(ev: _Evidence, theta: np.ndarray) -> float:
    """Evidence the projection must explain: surface-edge pixels lie on the court outline, and painted-line
    pixels in the near half (the far half is hold-out) lie on the near service line or the centre line."""
    try:
        c = _court_of(theta, ev.edge_pts, ev.size)
        m = _court_of(theta, ev.mask_pts, ev.size)
    except np.linalg.LinAlgError:
        return 1.0
    x, y = c[:, 0], c[:, 1]
    dx = np.minimum(np.abs(x), np.abs(x - COURT_W))
    dy = np.minimum(np.abs(y), np.abs(y - COURT_L))
    d = np.minimum(np.where((y > -1) & (y < COURT_L + 1), dx, 9), np.where((x > -1) & (x < COURT_W + 1), dy, 9))
    edge = float(np.minimum(d, 1.0).mean())
    x, y = m[:, 0], m[:, 1]
    inner = (x > 0.7) & (x < 9.3) & (y > 11.5) & (y < 19.0)
    if inner.sum() < 30:
        return 1.0
    x, y = x[inner], y[inner]
    d = np.minimum(np.abs(y - SERVICE_NEAR), np.where(y < SERVICE_NEAR + 0.6, np.abs(x - 5), 9))
    return 0.5 * edge + 0.5 * float(np.minimum(d, 0.5).mean() / 0.5)


def _total(ev, theta, tau=6.0):
    return float(_forward(ev, theta[None], tau)[0]) + 0.5 * _reverse(ev, theta)


BOUNDS_LO = np.array([-3, 15, 2.0, -1.2, 0.15, -0.15, 0.15, -0.05, -0.25, -0.25])
BOUNDS_HI = np.array([13, 30, 12.0, 1.2, 1.4, 0.15, 1.2, 0.7, 0.25, 0.25])


def fit_camera(ev: _Evidence, seed: int = 0, n_samples: int = 40000, n_refine: int = 12):
    rng = np.random.default_rng(seed)
    cands = _sample(rng, n_samples)
    cost = np.concatenate([_forward(ev, cands[i:i + 4000], 25.0) for i in range(0, n_samples, 4000)])
    order = np.argsort(cost)[:n_refine]
    best, best_c = None, 1e9
    scale = np.array([1, 1, 1, 0.1, 0.1, 0.03, 0.1, 0.1, 0.05, 0.05])

    def obj(z, tau):
        th = z * scale
        if np.any(th < BOUNDS_LO) or np.any(th > BOUNDS_HI):
            return 5.0
        return _total(ev, th, tau)

    for i in order:
        z = cands[i] / scale
        for tau in (25.0, 8.0):
            z = minimize(obj, z, args=(tau,), method="Nelder-Mead", options={"maxiter": 600, "xatol": 1e-3, "fatol": 1e-5}).x
        c = obj(z, 6.0)
        if c < best_c:
            best, best_c = z * scale, c
    if best is None or best_c >= 1.0:
        raise CalibrationError("the visible lines and court edges do not match a padel court from this view")
    z = best / scale
    for _ in range(3):
        z = minimize(obj, z, args=(6.0,), method="Nelder-Mead", options={"maxiter": 3000, "xatol": 1e-4, "fatol": 1e-7}).x
    return z * scale, obj(z, 6.0)


# --- hold-out validation ---------------------------------------------------------------------------------

def _profile_offsets(ev: _Evidence, gray: np.ndarray, theta, world: np.ndarray, step: np.ndarray, kind: str, reach_m: float = 0.8):
    """For each 3-D point, look along the image direction of `step` (1 m in the world) for the feature the
    point should be on: a bright ridge (painted line) or the strongest edge (top of the net).
    Returns offsets in metres for the samples where the feature is clear, and the number of samples in view."""
    p0, ok0 = project(theta, world, ev.size)
    p1, ok1 = project(theta, world + step, ev.size)
    out, n_vis = [], 0
    for a, b, ok in zip(p0, p1, ok0 & ok1 & ev.inside(p0, 6)):
        if not ok:
            continue
        v = b - a
        ppm = float(np.hypot(*v))  # pixels per metre along the search direction here
        if ppm < 3:
            continue
        n_vis += 1
        u = v / ppm
        r = int(np.clip(reach_m * ppm, 4, 60))
        ts = np.arange(-r - 3, r + 4)
        xs, ys = a[0] + ts * u[0], a[1] + ts * u[1]
        if xs.min() < 1 or xs.max() >= ev.w - 1 or ys.min() < 1 or ys.max() >= ev.h - 1:
            continue
        prof = cv2.remap(gray, xs.astype(np.float32)[None], ys.astype(np.float32)[None], cv2.INTER_LINEAR)[0].astype(float)
        if kind == "ridge":
            half = max(2, int(round(0.25 * ppm)))
            base = np.array([max(prof[max(0, i - half):i].min(initial=255.0), prof[i + 1:i + 1 + half].min(initial=255.0))
                             for i in range(len(prof))])
            g = (prof - base)[3:-3]  # brighter than BOTH sides: the far edge of a shadow is not a painted line
            thr = 10.0
        else:
            g = np.abs(np.gradient(cv2.GaussianBlur(prof[None], (0, 0), 1.0)[0]))[3:-3]
            thr = 5.0
        k = int(np.argmax(g))
        # the feature must stand out from everything else within reach
        if g[k] < thr or g[k] < 2.0 * (np.median(g) + 1):
            continue
        out.append(((k - r) / ppm, k - r))
    return np.array(out).reshape(-1, 2), n_vis


def holdout(ev: _Evidence, bg: np.ndarray, theta) -> dict:
    gray = cv2.cvtColor(bg, cv2.COLOR_BGR2GRAY)
    res = {}
    xs = np.arange(0.5, 9.51, 0.25)
    xs = xs[np.abs(xs - 5) > 0.3]  # the centre line crosses here
    z = np.zeros(len(xs))
    off, n = _profile_offsets(ev, gray, theta, np.c_[xs, _col(SERVICE_FAR, len(xs)), z], np.array([0, 1.0, 0]), "ridge", reach_m=1.2)
    res["far_service_line"] = _summ(off, n)
    hs = NET_H_MID + (NET_H_POST - NET_H_MID) * np.abs(xs - 5) / 5
    off, n = _profile_offsets(ev, gray, theta, np.c_[xs, _col(NET_Y, len(xs)), hs], np.array([0, 0, -1.0]), "edge", reach_m=0.5)
    res["net_top"] = _summ(off, n)
    return res


def _summ(off: np.ndarray, n_vis: int) -> dict:
    if n_vis < 6 or len(off) < max(5, 0.5 * n_vis):
        return {"measurable": False, "n": int(len(off)), "visible": n_vis}
    px = float(np.median(off[:, 1]))
    off = off[:, 0]
    med = float(np.median(off))
    mad = float(np.median(np.abs(off - med)) * 1.4826)
    # a feature that really is the landmark runs parallel to the prediction: the offsets agree with each other
    if mad > 0.25:
        return {"measurable": False, "n": int(len(off)), "visible": n_vis, "scatter_m": round(mad, 2)}
    ok = abs(med) <= HOLDOUT_MAX_M or (abs(med) <= HOLDOUT_FAR_M and abs(px) <= HOLDOUT_FAR_PX)
    return {"measurable": True, "n": int(len(off)), "visible": n_vis, "median_m": round(med, 2), "median_px": round(px, 1),
            "scatter_m": round(mad, 2), "ok": bool(ok)}


def support(ev: _Evidence, theta) -> tuple[float, dict]:
    px, ok = project(theta, ALL_PTS, ev.size)
    vis = ok & ev.inside(px, 5)
    hit = ev.dt_at(px, ~IS_PAINTED) <= 3.0
    per = {}
    for i, nme in enumerate(FEATURE_NAMES):
        sel = (FEAT_IDX == i) & vis
        per[nme] = {"visible_frac": round(float(sel.sum() / (FEAT_IDX == i).sum()), 2),
                    "on_evidence_frac": round(float(hit[sel].mean()), 2) if sel.sum() else None}
    sel = vis & IS_PAINTED
    return (float(hit[sel].mean()) if sel.any() else 0.0), per


def model_calibrate(bg: np.ndarray, seed: int = 0) -> Calibration:
    """Automatic calibration of a static view from its background image. Raises CalibrationError when no fit exists."""
    ev = _Evidence(bg)
    theta, _ = fit_camera(ev, seed)
    return _assess(ev, bg, theta)


# A ball-following export is a window sliding over the picture of one fixed camera. The assembled view is then a
# piece of that picture whose optical axis can lie far from its centre, which the blind search does not cover.
AXIS_LIMIT_WIDE = 0.7


def carry_over(theta: np.ndarray, size: tuple[int, int], offset: tuple[float, float], canvas: tuple[int, int]) -> np.ndarray:
    """The camera fitted on one steady view (size), expressed for the assembled view (canvas) that contains it at offset."""
    (w, h), (cw, ch) = size, canvas
    r = max(w, h) / float(max(cw, ch))
    th = np.array(theta, float)
    th[6] = theta[6] * r
    th[7] = theta[7] / (r * r)
    th[8] = theta[8] * r + (offset[0] + w / 2 - cw / 2) / max(cw, ch)
    th[9] = theta[9] * r + (offset[1] + h / 2 - ch / 2) / max(cw, ch)
    return th


def model_refine(bg: np.ndarray, start: np.ndarray) -> Calibration:
    """Calibration of the assembled view starting from a camera found on one of its steady parts. The result is
    judged by the same hold-out check as a blind fit. Raises CalibrationError when the start does not fit at all."""
    ev = _Evidence(bg)
    lo, hi = BOUNDS_LO.copy(), BOUNDS_HI.copy()
    lo[8:], hi[8:] = -AXIS_LIMIT_WIDE, AXIS_LIMIT_WIDE
    scale = np.array([1, 1, 1, 0.1, 0.1, 0.03, 0.1, 0.1, 0.05, 0.05])

    def obj(z, tau):
        th = z * scale
        if np.any(th < lo) or np.any(th > hi):
            return 5.0
        return _total(ev, th, tau)

    z = np.asarray(start, float) / scale
    if obj(z, 25.0) >= 1.0:
        raise CalibrationError("the camera of the steady part does not match the assembled view")
    for tau in (8.0, 6.0, 6.0):
        z = minimize(obj, z, args=(tau,), method="Nelder-Mead", options={"maxiter": 3000, "xatol": 1e-4, "fatol": 1e-7}).x
    return _assess(ev, bg, z * scale)


def _assess(ev: _Evidence, bg: np.ndarray, theta: np.ndarray) -> Calibration:
    w, h = ev.size
    H = homography(theta, ev.size)
    sup, per = support(ev, theta)
    ho = holdout(ev, bg, theta)
    meas = {k: v for k, v in ho.items() if v["measurable"]}
    worst = max((abs(v["median_m"]) for v in meas.values()), default=None)
    notes: list[str] = []
    bad = [k for k, v in meas.items() if not v["ok"]]
    cal = Calibration((w, h), float(theta[7]), H.tolist(), "auto_model", 0.0, sup, (0.0, 0.0), False, notes)
    cal.check = {"n": len(meas), "maxHoldOutM": round(worst, 2) if worst is not None else None, "features": ho, "fit": per,
                 "camera": {"x": round(float(theta[0]), 2), "y": round(float(theta[1]), 2), "height": round(float(theta[2]), 2)},
                 "theta": [round(float(v), 6) for v in theta]}
    px, ok = project(theta, ALL_PTS, ev.size)
    vis = ok & ev.inside(px, 5)
    cal.reproj_err_px = float(np.minimum(ev.dt_at(px[vis], ~IS_PAINTED[vis]), 20).mean()) if vis.any() else 99.0
    edge = cal.image_to_court(np.array([[w * 0.25, h - 1], [w / 2, h - 1], [w * 0.75, h - 1]]))
    far = cal.court_to_image(np.array([[5.0, 0.0]]))[0]
    cal.visible_y_range = (0.0 if far[1] >= 0 else float(cal.image_to_court(np.array([[w / 2, 0]]))[0][1]),
                           float(np.clip(np.median(edge[:, 1]), 0, COURT_L)))
    walls_ok = sum(1 for k, v in per.items() if k.endswith("wall") and v["visible_frac"] >= 0.1 and (v["on_evidence_frac"] or 0) >= 0.6)
    # a fit that ends on a search limit (camera position, focal length...) was stopped by the limit, not by the evidence
    at_limit = bool(np.any(theta[[0, 1, 2, 6]] <= BOUNDS_LO[[0, 1, 2, 6]] + 1e-3) or np.any(theta[[0, 1, 2, 6]] >= BOUNDS_HI[[0, 1, 2, 6]] - 1e-3))
    if at_limit:
        notes.append("the fitted camera lies on a search limit")
    if sup < MIN_SUPPORT:
        notes.append(f"only {sup:.0%} of the projected painted lines lie on line pixels")
    # Two edges of the surface pin the outline. One edge is enough when both independent landmarks, which the fit
    # never saw, agree with it: a view along a glass wall shows that wall as a dark band, not as an edge.
    outline_ok = walls_ok >= 2 or (walls_ok >= 1 and len(meas) >= 2 and not bad)
    if not outline_ok:
        notes.append("fewer than two edges of the court surface match the projection")
    if len(meas) < MIN_HOLDOUT_FEATURES:
        notes.append("no independent landmark (far service line, top of the net) could be measured to check the projection")
    elif bad:
        notes.append(f"independent landmarks disagree with the projection: {', '.join(bad)} (up to {worst:.2f} m)")
    cal.valid = bool(not at_limit and sup >= MIN_SUPPORT and outline_ok and len(meas) >= MIN_HOLDOUT_FEATURES and not bad)
    return cal
