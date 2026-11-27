"""Download the person detector (YOLOX-s, Apache-2.0) and verify its checksum.

Model weights are not committed. Source: github.com/Megvii-BaseDetection/YOLOX releases (0.1.1rc0).
"""
import hashlib
import os
import sys
import urllib.request

URL = "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx"
DEST = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "models", "yolox_s.onnx")


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


if __name__ == "__main__":
    expected = os.environ.get("YOLOX_S_SHA256", "")
    os.makedirs(os.path.dirname(DEST), exist_ok=True)
    if not os.path.exists(DEST):
        print("downloading", URL)
        urllib.request.urlretrieve(URL, DEST + ".part")
        os.replace(DEST + ".part", DEST)
    digest = sha256(DEST)
    print("sha256", digest)
    if expected and digest != expected:
        os.remove(DEST)
        sys.exit("checksum mismatch: refusing to use the downloaded model")
