"""Court calibration experiment for a fixed behind-court camera.

1. Segment the blue floor on a median background frame and sample the left/right floor boundaries
   (foot of the side glass) and the white service lines.
2. Fit one radial distortion coefficient k1 so those lines become straight.
3. Intersect the straightened lines to get court landmarks and fit a floor homography
   (court metres: x 0..10 left->right as seen from the camera, y 0..20 from far back wall to near back wall).
4. Draw the reprojected court model on the frame for visual review.

Usage: python lab/calibrate.py BG.png OUT_PREFIX
"""
import json
import sys
import cv2
import numpy as np
from scipy.optimize import minimize_scalar

bg = cv2.imread(sys.argv[1])
out = sys.argv[2]
h, w = bg.shape[:2]
cx, cy = w / 2, h / 2
norm = max(w, h)


def undist(pts, k1):
    p = np.asarray(pts, float)
    xn, yn = (p[:, 0] - cx) / norm, (p[:, 1] - cy) / norm
    r2 = xn * xn + yn * yn
    f = 1 + k1 * r2
    return np.stack([xn * f * norm + cx, yn * f * norm + cy], 1)


def redist(pts, k1, iters=20):
    p = np.asarray(pts, float)
    xu, yu = (p[:, 0] - cx) / norm, (p[:, 1] - cy) / norm
    xd, yd = xu.copy(), yu.copy()
    for _ in range(iters):
        r2 = xd * xd + yd * yd
        f = 1 + k1 * r2
        xd, yd = xu / f, yu / f
    return np.stack([xd * norm + cx, yd * norm + cy], 1)


hsv = cv2.cvtColor(bg, cv2.COLOR_BGR2HSV)
blue = cv2.inRange(hsv, (92, 18, 90), (128, 255, 255))
blue = cv2.morphologyEx(blue, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
blue = cv2.morphologyEx(blue, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
# keep the largest component (the playing floor)
n, lab, stats, _ = cv2.connectedComponentsWithStats(blue)
big = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
floor = (lab == big).astype(np.uint8) * 255
cv2.imwrite(out + "_floor.png", floor)

left, right = [], []
for y in range(75, h - 120, 3):
    xs = np.where(floor[y] > 0)[0]
    if len(xs) < 50:
        continue
    if xs[0] > 3:
        left.append((xs[0], y))
    if xs[-1] < w - 4:
        right.append((xs[-1], y))
left, right = np.array(left, float), np.array(right, float)

# white line pixels: bright, low saturation, inside floor hull
# line pixels: locally brighter than the surrounding floor (white top-hat) and low saturation
gray = cv2.cvtColor(bg, cv2.COLOR_BGR2GRAY)
tophat = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (15, 15)))
white = ((tophat > 30) & (hsv[:, :, 1] < 110)).astype(np.uint8)
cv2.imwrite(out + "_white.png", white * 255)
hull = cv2.dilate(floor, np.ones((15, 15), np.uint8))
white &= (hull > 0)


def row_line_points(y0, y1, x0, x1):
    pts = []
    for x in range(x0, x1, 4):
        col = white[y0:y1, x]
        ys = np.where(col > 0)[0]
        if len(ys):
            pts.append((x, y0 + ys.mean()))
    return np.array(pts, float)


near_service = row_line_points(405, 455, 5, 900)
near_service = near_service[np.abs(near_service[:, 0] - 476) > 12]  # drop centre-line pixels
far_service = row_line_points(78, 92, 335, 618)
far_service = far_service[np.abs(far_service[:, 0] - 476) > 6]
centre = []
for y in range(90, 470, 4):
    if 150 < y < 175:
        continue
    xs = np.where(white[y, 440:520] > 0)[0]
    if len(xs):
        centre.append((440 + xs.mean(), y))
centre = np.array(centre, float)
# robustly trim outliers of side boundaries (players / benches)


def trim(p, k=2.5):
    for _ in range(3):
        A = np.c_[p[:, 1], np.ones(len(p))]
        coef, *_ = np.linalg.lstsq(A, p[:, 0], rcond=None)
        r = p[:, 0] - A @ coef
        s = np.median(np.abs(r)) * 1.4826 + 0.5
        p = p[np.abs(r) < k * s]
    return p


left, right = trim(left), trim(right)
groups = {"left": left, "right": right, "near_service": near_service, "far_service": far_service, "centre": centre}


def line_resid(p):
    m = p.mean(0)
    u, s, vt = np.linalg.svd(p - m)
    return s[-1] ** 2 / len(p)


def cost(k1):
    return sum(line_resid(undist(p, k1)) for p in groups.values() if len(p) > 5)


res = minimize_scalar(cost, bounds=(-0.6, 0.6), method="bounded")
k1 = float(res.x)
print("k1", k1, "cost before", cost(0.0), "after", res.fun)


def fit_line(p):
    m = p.mean(0)
    u, s, vt = np.linalg.svd(p - m)
    d = vt[0]
    nrm = np.array([-d[1], d[0]])
    return np.array([nrm[0], nrm[1], -nrm @ m])  # ax+by+c=0


L = {k: fit_line(undist(p, k1)) for k, p in groups.items()}
# far baseline: top edge of floor between the far corners
top = []
for x in range(360, 595, 3):
    ys = np.where(floor[:, x] > 0)[0]
    if len(ys):
        top.append((x, ys[0]))
L["far_base"] = fit_line(undist(np.array(top, float), k1))


def X(a, b):
    p = np.cross(L[a], L[b])
    return p[:2] / p[2]


img_pts, world = [], []
for a, b, wpt in [("left", "far_base", (0, 0)), ("right", "far_base", (10, 0)),
                  ("left", "far_service", (0, 3.05)), ("right", "far_service", (10, 3.05)),
                  ("centre", "far_service", (5, 3.05)), ("centre", "near_service", (5, 16.95)),
                  ("left", "near_service", (0, 16.95)), ("right", "near_service", (10, 16.95))]:
    img_pts.append(X(a, b))
    world.append(wpt)
img_pts, world = np.array(img_pts), np.array(world, float)
H, _ = cv2.findHomography(world, img_pts)  # world -> undistorted image
Hinv = np.linalg.inv(H)
proj = cv2.perspectiveTransform(world[None], H)[0]
err = np.linalg.norm(proj - img_pts, axis=1)
print("landmark reprojection err px (undistorted):", err.round(2))
# predicted net line (y=10) check vs observed net base ~ (476,160)
net_c = redist(cv2.perspectiveTransform(np.array([[[5, 10]]], float), H)[0], k1)[0]
print("predicted net centre floor point (distorted px):", net_c.round(1), "observed approx (476,160)")

# draw court model
vis = bg.copy()


def draw_world_line(p0, p1, col):
    ts = np.linspace(0, 1, 60)
    pts = np.array([[p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t] for t in ts])
    ip = redist(cv2.perspectiveTransform(pts[None], H)[0], k1)
    cv2.polylines(vis, [ip.astype(np.int32)], False, col, 1, cv2.LINE_AA)


for seg in [((0, 0), (10, 0)), ((0, 20), (10, 20)), ((0, 0), (0, 20)), ((10, 0), (10, 20)),
            ((0, 3.05), (10, 3.05)), ((0, 16.95), (10, 16.95)), ((5, 3.05), (5, 16.95)), ((0, 10), (10, 10))]:
    draw_world_line(*seg, (0, 0, 255))
for k, p in groups.items():
    for x, y in p.astype(int):
        cv2.circle(vis, (x, y), 1, (0, 255, 0), -1)
cv2.imwrite(out + "_reproj.png", cv2.resize(vis, (w * 2, h * 2), interpolation=cv2.INTER_CUBIC))
# visible floor region in court coordinates (bottom frame edge)
bottom = undist(np.array([[x, h - 1] for x in range(0, w, 50)], float), k1)
bw = cv2.perspectiveTransform(bottom[None], Hinv)[0]
print("court y at bottom frame edge:", bw[:, 1].round(2))
json.dump({"image_size": [w, h], "k1": k1, "center": [cx, cy], "norm": norm,
           "H_world_to_undist": H.tolist(), "landmarks_px": img_pts.tolist(), "landmarks_world": world.tolist(),
           "reproj_err_px": err.tolist(), "visible_y_max": float(np.median(bw[:, 1]))},
          open(out + ".json", "w"), indent=1)
