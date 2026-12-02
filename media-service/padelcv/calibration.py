"""Court calibration: floor homography (+ one radial distortion coefficient) for behind-court cameras.

Court coordinates (metres): x in [0, 10] left->right as seen from the camera, y in [0, 20] from the far
back wall (y=0) to the near back wall (y=20). Net at y=10; service lines at y=3.05 and y=16.95.

auto_calibrate() below is the older method: it needs the far back wall, both side walls and both
service lines, and a nearly centred camera. modelfit.model_calibrate() is tried first and needs none of
that. When neither yields a valid result, court coordinates are unavailable until a person marks the court.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict

import cv2
import numpy as np
from scipy.optimize import minimize_scalar

COURT_W, COURT_L, NET_Y = 10.0, 20.0, 10.0
SERVICE_FAR, SERVICE_NEAR = 3.05, 16.95

COURT_SEGMENTS = [((0, 0), (10, 0)), ((0, 20), (10, 20)), ((0, 0), (0, 20)), ((10, 0), (10, 20)),
                  ((0, SERVICE_FAR), (10, SERVICE_FAR)), ((0, SERVICE_NEAR), (10, SERVICE_NEAR)),
                  ((5, SERVICE_FAR), (5, SERVICE_NEAR)), ((0, NET_Y), (10, NET_Y))]


class CalibrationError(Exception):
    pass


@dataclass
class Calibration:
    image_size: tuple[int, int]
    k1: float
    H: list  # world -> undistorted image (3x3)
    method: str  # "auto" | "manual"
    reproj_err_px: float
    line_support: float  # fraction of projected painted-line samples that land on line-like pixels
    visible_y_range: tuple[float, float]  # court-y span visible on the floor
    valid: bool
    notes: list
    check: dict | None = None  # hold-out validation (landmarks the fit never saw)

    def to_dict(self):
        d = asdict(self)
        d["H"] = [list(map(float, r)) for r in np.asarray(self.H)]
        return d

    @staticmethod
    def from_dict(d: dict) -> "Calibration":
        return Calibration(tuple(d["image_size"]), float(d["k1"]), d["H"], d["method"], float(d["reproj_err_px"]),
                           float(d["line_support"]), tuple(d["visible_y_range"]), bool(d["valid"]), list(d.get("notes", [])), d.get("check"))

    # --- geometry -------------------------------------------------------------------------------
    @property
    def _c(self):
        w, h = self.image_size
        return w / 2, h / 2, float(max(w, h))

    def undistort(self, pts) -> np.ndarray:
        cx, cy, n = self._c
        p = np.asarray(pts, float).reshape(-1, 2)
        xn, yn = (p[:, 0] - cx) / n, (p[:, 1] - cy) / n
        f = 1 + self.k1 * (xn * xn + yn * yn)
        return np.stack([xn * f * n + cx, yn * f * n + cy], 1)

    def distort(self, pts, iters: int = 20) -> np.ndarray:
        cx, cy, n = self._c
        p = np.asarray(pts, float).reshape(-1, 2)
        xu, yu = (p[:, 0] - cx) / n, (p[:, 1] - cy) / n
        xd, yd = xu.copy(), yu.copy()
        for _ in range(iters):
            f = 1 + self.k1 * (xd * xd + yd * yd)
            xd, yd = xu / f, yu / f
        return np.stack([xd * n + cx, yd * n + cy], 1)

    def image_to_court(self, pts) -> np.ndarray:
        u = self.undistort(pts)
        Hinv = np.linalg.inv(np.asarray(self.H, float))
        return cv2.perspectiveTransform(u[None], Hinv)[0]

    def court_to_image(self, pts) -> np.ndarray:
        p = np.asarray(pts, float).reshape(-1, 2)
        u = cv2.perspectiveTransform(p[None], np.asarray(self.H, float))[0]
        return self.distort(u)

    def court_polylines(self, samples: int = 40) -> list[list[list[float]]]:
        out = []
        for (x0, y0), (x1, y1) in COURT_SEGMENTS:
            ts = np.linspace(0, 1, samples)
            pts = np.stack([x0 + (x1 - x0) * ts, y0 + (y1 - y0) * ts], 1)
            ip = self.court_to_image(pts)
            out.append([[round(float(a), 1), round(float(b), 1)] for a, b in ip])
        return out


# --- line evidence ---------------------------------------------------------------------------------

def line_mask(img: np.ndarray) -> np.ndarray:
    """Pixels that look like painted court lines: locally brighter than surroundings and unsaturated."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    k = max(9, int(round(img.shape[1] / 60)) | 1)
    tophat = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    return ((tophat > 40) & (hsv[:, :, 1] < 80)).astype(np.uint8)


def floor_mask(img: np.ndarray) -> np.ndarray:
    """Largest connected region with the court surface colour (sampled from the lower-centre of the frame)."""
    h, w = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    sample = hsv[int(h * 0.45):int(h * 0.8), int(w * 0.3):int(w * 0.7)].reshape(-1, 3)
    sample = sample[sample[:, 1] > 25]
    if len(sample) < 100:
        raise CalibrationError("no coloured court surface found")
    hue = float(np.median(sample[:, 0]))
    lo = np.array([max(0, hue - 14), 18, 60], np.uint8)
    hi = np.array([min(179, hue + 14), 255, 255], np.uint8)
    m = cv2.inRange(hsv, lo, hi)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
    if n < 2:
        raise CalibrationError("court surface segmentation failed")
    big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    if stats[big, cv2.CC_STAT_AREA] < 0.15 * h * w:
        raise CalibrationError("court surface covers too little of the frame")
    return (lab == big).astype(np.uint8)


def _fit_line(p: np.ndarray) -> np.ndarray:
    m = p.mean(0)
    _, _, vt = np.linalg.svd(p - m)
    d = vt[0]
    nrm = np.array([-d[1], d[0]])
    return np.array([nrm[0], nrm[1], -nrm @ m])


def _line_rms(p: np.ndarray) -> float:
    m = p.mean(0)
    _, s, _ = np.linalg.svd(p - m)
    return float(s[-1] / np.sqrt(len(p)))


def _robust_x_of_y(p: np.ndarray, k: float = 2.5) -> np.ndarray:
    for _ in range(3):
        if len(p) < 6:
            return p
        A = np.c_[p[:, 1], np.ones(len(p))]
        coef, *_ = np.linalg.lstsq(A, p[:, 0], rcond=None)
        r = p[:, 0] - A @ coef
        s = np.median(np.abs(r)) * 1.4826 + 0.5
        p = p[np.abs(r) < k * s]
    return p


def _horizontal_lines(lines: np.ndarray, floor: np.ndarray) -> list[np.ndarray]:
    """Find near-horizontal painted lines as peaks of the per-row line-pixel density.

    Returns a list of point arrays (x, y) sorted top-to-bottom. Each band is followed column by
    column so slightly slanted/curved (lens distortion) lines are captured.
    """
    h, w = lines.shape
    fl = floor_dilated(floor) > 0
    m = (lines > 0) & fl
    width = np.maximum(fl.sum(1), 1)
    dens = m.sum(1) / width
    dens = np.convolve(dens, np.ones(3) / 3, mode="same")
    peaks = [y for y in range(2, h - 2) if dens[y] > 0.22 and dens[y] == dens[max(0, y - 8):y + 9].max()]
    out = []
    half = max(6, int(h * 0.025))
    for yp in peaks:
        pts = []
        cols = np.nonzero(fl[yp])[0]
        if len(cols) == 0:
            continue
        for x in range(int(cols[0]), int(cols[-1]) + 1, 3):
            ys = np.nonzero(m[max(0, yp - half):yp + half + 1, x])[0]
            if len(ys):
                pts.append((x, yp - half + float(np.median(ys))))
        p = np.array(pts, float)
        if len(p) > 10 and p[:, 0].max() - p[:, 0].min() > w * 0.12:
            out.append(p)
    return sorted(out, key=lambda p: p[:, 1].mean())


def floor_dilated(floor: np.ndarray) -> np.ndarray:
    return cv2.dilate(floor, np.ones((15, 15), np.uint8))


def auto_calibrate(bg: np.ndarray) -> Calibration:
    """Automatic calibration from a background (median) frame of a static camera."""
    h, w = bg.shape[:2]
    floor = floor_mask(bg)
    lines = line_mask(bg) & floor_dilated(floor)
    notes = []

    left, right, top = [], [], []
    for y in range(int(h * 0.05), int(h * 0.92), 3):
        xs = np.nonzero(floor[y])[0]
        if len(xs) < w * 0.05:
            continue
        if xs[0] > 3:
            left.append((xs[0], y))
        if xs[-1] < w - 4:
            right.append((xs[-1], y))
    left, right = _robust_x_of_y(np.array(left, float)), _robust_x_of_y(np.array(right, float))
    if len(left) < 10 or len(right) < 10:
        raise CalibrationError("side walls not visible")
    xl, xr = left[:, 0].min(), right[:, 0].max()
    for x in range(int(w * 0.02), w - int(w * 0.02), 3):
        ys = np.nonzero(floor[:, x])[0]
        if len(ys) and ys[0] > 2:
            top.append((x, ys[0]))
    top = np.array(top, float)
    if len(top) < 10:
        raise CalibrationError("far back wall not visible")
    # keep the flat part of the top edge (far baseline), discard the slanted side-wall parts
    ymin = np.percentile(top[:, 1], 10)
    top = top[top[:, 1] < ymin + max(3, h * 0.012)]

    hl = _horizontal_lines(lines, floor)
    if len(hl) < 2:
        raise CalibrationError("service lines not found")
    far_base_y = float(np.median(top[:, 1]))
    hl = [p for p in hl if p[:, 1].mean() > far_base_y + 2]
    if len(hl) < 2:
        raise CalibrationError("service lines not found below the far wall")
    far_service = hl[0]
    lower = [p for p in hl[1:] if p[:, 1].mean() > far_base_y + (h - far_base_y) * 0.35]
    if not lower:
        raise CalibrationError("near service line not found")
    # the near service line spans (almost) the full visible court width; overlays/logos are shorter
    near_service = max(lower, key=lambda p: p[:, 0].max() - p[:, 0].min())
    if near_service is far_service:
        raise CalibrationError("only one service line visible")

    # centre line: vertical-ish line pixels between the two service lines near the middle of the floor
    y0, y1 = int(far_service[:, 1].mean()) + 4, int(near_service[:, 1].mean()) - 4
    centre = []
    for y in range(y0, y1, 3):
        row = np.nonzero(lines[y])[0]
        fl = np.nonzero(floor[y])[0]
        if len(row) == 0 or len(fl) == 0:
            continue
        mid = (fl[0] + fl[-1]) / 2
        cand = row[np.abs(row - mid) < (fl[-1] - fl[0]) * 0.15]
        if len(cand):
            centre.append((float(np.median(cand)), y))
    centre = _robust_x_of_y(np.array(centre, float)) if len(centre) >= 6 else np.zeros((0, 2))
    if len(centre) < 6:
        raise CalibrationError("centre service line not found")
    # drop centre-line pixels from the horizontal lines
    cx_far = np.polyval(np.polyfit(centre[:, 1], centre[:, 0], 1), far_service[:, 1].mean())
    cx_near = np.polyval(np.polyfit(centre[:, 1], centre[:, 0], 1), near_service[:, 1].mean())
    far_service = far_service[np.abs(far_service[:, 0] - cx_far) > 6]
    near_service = near_service[np.abs(near_service[:, 0] - cx_near) > 10]

    groups = {"left": left, "right": right, "far_service": far_service, "near_service": near_service,
              "centre": centre, "far_base": top}
    cx, cy, n = w / 2, h / 2, float(max(w, h))

    def und(p, k1):
        xn, yn = (p[:, 0] - cx) / n, (p[:, 1] - cy) / n
        f = 1 + k1 * (xn * xn + yn * yn)
        return np.stack([xn * f * n + cx, yn * f * n + cy], 1)

    def cost(k1):
        return sum(_line_rms(und(p, k1)) ** 2 * len(p) for p in groups.values() if len(p) > 5)

    k1 = float(minimize_scalar(cost, bounds=(-0.5, 0.5), method="bounded").x)
    L = {k: _fit_line(und(p, k1)) for k, p in groups.items()}

    def X(a, b):
        p = np.cross(L[a], L[b])
        if abs(p[2]) < 1e-9:
            raise CalibrationError("degenerate line intersection")
        return p[:2] / p[2]

    corr = [("left", "far_base", (0, 0)), ("right", "far_base", (10, 0)),
            ("left", "far_service", (0, SERVICE_FAR)), ("right", "far_service", (10, SERVICE_FAR)),
            ("centre", "far_service", (5, SERVICE_FAR)), ("centre", "near_service", (5, SERVICE_NEAR)),
            ("left", "near_service", (0, SERVICE_NEAR)), ("right", "near_service", (10, SERVICE_NEAR))]
    img_pts = np.array([X(a, b) for a, b, _ in corr])
    world = np.array([c[2] for c in corr], float)
    H, _ = cv2.findHomography(world, img_pts)
    if H is None:
        raise CalibrationError("homography fit failed")
    err = float(np.mean(np.linalg.norm(cv2.perspectiveTransform(world[None], H)[0] - img_pts, axis=1)))
    cal = Calibration((w, h), k1, H.tolist(), "auto", err, 0.0, (0.0, 0.0), False, notes)
    _finalise(cal, bg)
    return cal


def manual_calibrate(image_size: tuple[int, int], pairs: list[dict], img: np.ndarray | None = None) -> Calibration:
    """pairs: [{"image": [x, y], "court": [X, Y]}] with >= 4 non-collinear points (k1 assumed 0)."""
    if len(pairs) < 4:
        raise CalibrationError("manual calibration needs at least 4 points")
    world = np.array([p["court"] for p in pairs], float)
    img_pts = np.array([p["image"] for p in pairs], float)
    H, _ = cv2.findHomography(world, img_pts, 0)
    if H is None:
        raise CalibrationError("points are degenerate")
    err = float(np.mean(np.linalg.norm(cv2.perspectiveTransform(world[None], H)[0] - img_pts, axis=1)))
    cal = Calibration(tuple(image_size), 0.0, H.tolist(), "manual", err, 0.0, (0.0, 0.0), False, [])
    _finalise(cal, img)
    return cal


def _finalise(cal: Calibration, img: np.ndarray | None) -> None:
    w, h = cal.image_size
    # visible floor span: court-y at the top/bottom image edges near the centre column
    try:
        edge = cal.image_to_court(np.array([[w / 2, h - 1], [w * 0.25, h - 1], [w * 0.75, h - 1]]))
        y_max = float(np.clip(np.median(edge[:, 1]), 0, COURT_L))
    except Exception:  # noqa: BLE001
        y_max = COURT_L
    far = cal.court_to_image(np.array([[5.0, 0.0]]))[0]
    y_min = 0.0 if far[1] >= 0 else float("nan")
    cal.visible_y_range = (y_min, y_max)
    if img is not None:
        lm = line_mask(img)
        hits = total = 0
        for (x0, y0), (x1, y1) in COURT_SEGMENTS[4:7]:  # painted lines only (service + centre)
            ts = np.linspace(0, 1, 80)
            pts = np.stack([x0 + (x1 - x0) * ts, y0 + (y1 - y0) * ts], 1)
            ip = cal.court_to_image(pts)
            for x, y in ip:
                xi, yi = int(round(x)), int(round(y))
                if 2 <= xi < w - 2 and 2 <= yi < h - 2:
                    total += 1
                    hits += int(lm[yi - 2:yi + 3, xi - 2:xi + 3].any())
        cal.line_support = hits / total if total else 0.0
    # sanity: court must project to a plausible convex quadrilateral, net between service lines
    ys = [cal.court_to_image(np.array([[5.0, y]]))[0][1] for y in (0, SERVICE_FAR, NET_Y, SERVICE_NEAR)]
    monotonic = all(a < b for a, b in zip(ys, ys[1:]))
    if not monotonic:
        cal.notes.append("court landmarks are not ordered far-to-near")
    cal.valid = bool(monotonic and cal.reproj_err_px < 6 and (img is None or cal.line_support >= 0.5))
    if img is not None and cal.line_support < 0.5:
        cal.notes.append(f"only {cal.line_support:.0%} of projected court lines are supported by the image")
