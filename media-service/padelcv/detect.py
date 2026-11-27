"""Person detection with YOLOX (Apache-2.0) through ONNX Runtime (MIT).

Far-court players behind a wide camera are ~15-25 px tall. YOLOX-s has a fixed 640x640 input, so
besides the full frame we run an upscaled tile over the upper part of the image (where the far court
appears) and merge with NMS. This is a two-slice SAHI-style approach.
"""
from __future__ import annotations

import os
from dataclasses import dataclass

import cv2
import numpy as np

MODEL_PATH = os.environ.get("DETECTOR_MODEL", os.path.join(os.path.dirname(__file__), "..", "models", "yolox_s.onnx"))


@dataclass
class Det:
    x1: float
    y1: float
    x2: float
    y2: float
    conf: float

    @property
    def foot(self) -> tuple[float, float]:
        return (self.x1 + self.x2) / 2, self.y2


def _grids(size: int, strides=(8, 16, 32)):
    grids, exp = [], []
    for s in strides:
        n = size // s
        xv, yv = np.meshgrid(np.arange(n), np.arange(n))
        g = np.stack((xv, yv), 2).reshape(-1, 2)
        grids.append(g)
        exp.append(np.full((g.shape[0], 1), s))
    return np.concatenate(grids, 0).astype(np.float32), np.concatenate(exp, 0).astype(np.float32)


def nms(boxes: np.ndarray, scores: np.ndarray, thr: float) -> list[int]:
    if len(boxes) == 0:
        return []
    idx = cv2.dnn.NMSBoxes([[float(b[0]), float(b[1]), float(b[2] - b[0]), float(b[3] - b[1])] for b in boxes],
                           [float(s) for s in scores], 0.0, thr)
    return [int(i) for i in np.array(idx).reshape(-1)]


class PersonDetector:
    def __init__(self, model_path: str = MODEL_PATH, conf: float = 0.25, threads: int | None = None):
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads or int(os.environ.get("ORT_THREADS", "0")) or max(1, (os.cpu_count() or 2) - 1)
        self.sess = ort.InferenceSession(model_path, so, providers=["CPUExecutionProvider"])
        inp = self.sess.get_inputs()[0]
        self.input_name = inp.name
        self.size = int(inp.shape[2])
        self.grids, self.strides = _grids(self.size)
        self.conf = conf

    def _run(self, img: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        h, w = img.shape[:2]
        r = min(self.size / h, self.size / w)
        nw, nh = int(round(w * r)), int(round(h * r))
        pad = np.full((self.size, self.size, 3), 114, np.uint8)
        pad[:nh, :nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
        blob = pad.transpose(2, 0, 1)[None].astype(np.float32)
        out = self.sess.run(None, {self.input_name: blob})[0][0]
        xy = (out[:, :2] + self.grids) * self.strides
        wh = np.exp(out[:, 2:4]) * self.strides
        score = out[:, 4] * out[:, 5]  # objectness * person class prob (COCO class 0)
        keep = score > self.conf
        xy, wh, score = xy[keep], wh[keep], score[keep]
        boxes = np.concatenate([xy - wh / 2, xy + wh / 2], 1) / r
        return boxes, score

    def detect(self, frame: np.ndarray, far_band: float | None = 0.4,
               far_roi: tuple[int, int, int, int] | None = None) -> list[Det]:
        """Detect people.

        far_roi: (x0, y0, x1, y1) image region around the far court, re-run upscaled (preferred, from calibration).
        far_band: fallback when no calibration: fraction of image height (from top) re-run as tiles; None disables.
        """
        h, w = frame.shape[:2]
        boxes, scores = self._run(frame)
        all_b, all_s = [boxes], [scores]
        if far_roi is not None:
            x0, y0, x1, y1 = far_roi
            b, s = self._run(frame[y0:y1, x0:x1])
            if len(b):
                b[:, [0, 2]] += x0
                b[:, [1, 3]] += y0
                ok = b[:, 3] < y1 - 2
                all_b.append(b[ok])
                all_s.append(s[ok])
        elif far_band and h > 0:
            bh = int(h * far_band)
            # split the band into tiles with aspect close to square for maximum upscaling
            n_tiles = max(1, int(round(w / max(bh, 1) / 1.6)))
            tw = int(np.ceil(w / n_tiles))
            ov = int(tw * 0.12)
            for k in range(n_tiles):
                x0 = max(0, k * tw - ov)
                x1 = min(w, (k + 1) * tw + ov)
                b, s = self._run(frame[:bh, x0:x1])
                if len(b):
                    b[:, [0, 2]] += x0
                    # drop boxes touching the tile's lower cut (people cut by the band edge are found in the full pass)
                    ok = b[:, 3] < bh - 2
                    all_b.append(b[ok])
                    all_s.append(s[ok])
        B, S = np.concatenate(all_b), np.concatenate(all_s)
        keep = nms(B, S, 0.5)
        return [Det(*map(float, B[i]), float(S[i])) for i in keep]
