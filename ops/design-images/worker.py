"""OutDeck CPU image worker: real BiRefNet segmentation, no external inference.

Model/preprocessing references: BiRefNet (MIT, ZhengPeng 2024) and rembg
v2.0.67 (MIT, Daniel Gatis). URLs and exact weights are in models.json.
Accept image bytes only; callers cannot request URLs, files or model code.
"""
import argparse
import base64
import hashlib
import hmac
import io
import json
import os
from pathlib import Path
import sys
import threading
import warnings
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from PIL import Image, ImageFilter, ImageOps

MODEL = json.loads(Path(__file__).with_name("models.json").read_text())["birefnet-general-lite"]
MAX_BYTES = 12 * 1024 * 1024
MAX_BODY = 17 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 20_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)
SESSION = None
GATE = threading.BoundedSemaphore(1)


def session():
    global SESSION
    if SESSION is None:
        file = Path(os.environ.get("DESIGN_IMAGE_MODEL_ROOT", "/models")) / MODEL["filename"]
        if file.stat().st_size != MODEL["bytes"] or hashlib.sha256(file.read_bytes()).hexdigest() != MODEL["sha256"]:
            raise ValueError("Model integrity check failed")
        import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = max(1, min(8, int(os.environ.get("DESIGN_IMAGE_THREADS", "2"))))
        options.inter_op_num_threads = 1
        options.enable_cpu_mem_arena = False
        SESSION = ort.InferenceSession(str(file), sess_options=options, providers=["CPUExecutionProvider"])
    return SESSION


def remove_background(request):
    if not isinstance(request, dict):
        raise ValueError("Image operation must be an object")
    if set(request) - {"image", "feather", "erode"}:
        raise ValueError("Unknown image operation argument")
    encoded = request.get("image")
    if not isinstance(encoded, str) or len(encoded) > MAX_BODY:
        raise ValueError("Image is missing or too large")
    data = base64.b64decode(encoded, validate=True)
    if not data or len(data) > MAX_BYTES:
        raise ValueError("Image exceeds 12 MB")
    feather, erode = request.get("feather", 0), request.get("erode", 0)
    if isinstance(feather, bool) or not isinstance(feather, (int, float)) or not 0 <= feather <= 3:
        raise ValueError("Feather must be between 0 and 3 pixels")
    if isinstance(erode, bool) or not isinstance(erode, int) or not 0 <= erode <= 2:
        raise ValueError("Erode must be between 0 and 2 pixels")
    with Image.open(io.BytesIO(data)) as source:
        if source.format not in ("JPEG", "PNG", "WEBP") or source.width * source.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("Use a JPEG, PNG or WebP up to 20 megapixels")
        image = ImageOps.exif_transpose(source).convert("RGBA")
    original_alpha = np.asarray(image.getchannel("A"), dtype=np.float32) / 255.0
    already_transparent = float(np.mean(original_alpha < .99)) > .01
    # Transparent padding does not prove that a photograph is already cut out.
    # Always infer the subject, then preserve any pre-existing source alpha.
    rgb = image.convert("RGB").resize((MODEL["input_size"], MODEL["input_size"]), Image.Resampling.LANCZOS)
    pixels = np.asarray(rgb, dtype=np.float32) / 255.0
    pixels = (pixels - np.array([.485, .456, .406], dtype=np.float32)) / np.array([.229, .224, .225], dtype=np.float32)
    tensor = np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])
    engine = session()
    prediction = engine.run(None, {engine.get_inputs()[0].name: tensor})[0][0, 0]
    probability = 1.0 / (1.0 + np.exp(-np.clip(prediction, -30, 30)))
    low, high = float(probability.min()), float(probability.max())
    if not np.isfinite(probability).all() or high - low < .0001:
        raise ValueError("Segmentation did not find a usable subject")
    alpha = np.round((probability - low) / (high - low) * 255).clip(0, 255).astype(np.uint8)
    matte = Image.fromarray(alpha).resize(image.size, Image.Resampling.LANCZOS)
    if erode:
        matte = matte.filter(ImageFilter.MinFilter(erode * 2 + 1))
    if feather:
        matte = matte.filter(ImageFilter.GaussianBlur(feather))
    matte = Image.fromarray(np.round(np.asarray(matte) * original_alpha).astype(np.uint8))
    image.putalpha(matte)
    output = io.BytesIO()
    image.save(output, format="PNG", compress_level=6)
    result = output.getvalue()
    if len(result) > MAX_BYTES:
        raise ValueError("Cutout exceeds the asset size limit")
    alpha = np.asarray(matte)
    clear, solid = float(np.mean(alpha < 8)), float(np.mean(alpha > 247))
    bounds = Image.fromarray((alpha > 8).astype(np.uint8) * 255).getbbox()
    foreground = None if bounds is None else {"x": bounds[0] / image.width, "y": bounds[1] / image.height,
                                              "w": (bounds[2] - bounds[0]) / image.width, "h": (bounds[3] - bounds[1]) / image.height}
    notes = []
    if clear < .005 or solid < .002:
        notes.append("The matte has little subject/background separation; inspect its edges before using it.")
    return {"png": base64.b64encode(result).decode("ascii"), "width": image.width, "height": image.height,
            "model": "birefnet-general-lite", "model_sha256": MODEL["sha256"],
            "transparent_fraction": clear, "opaque_fraction": solid, "warnings": notes, "foreground_bounds": foreground,
            "already_transparent": already_transparent}


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.send_json(200 if self.path == "/health" else 404, {"service": "outdeck-images", "model": "birefnet-general-lite"})

    def do_POST(self):
        token = os.environ.get("DESIGN_IMAGE_WORKER_TOKEN", "")
        if token and not hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + token):
            return self.send_json(401, {"error": "Unauthorized"})
        if self.path != "/remove-background":
            return self.send_json(404, {"error": "Unknown operation"})
        if self.headers.get("Transfer-Encoding") or not self.headers.get("Content-Length", "").isdigit():
            return self.send_json(400, {"error": "A bounded body is required"})
        size = int(self.headers["Content-Length"])
        if not 0 < size <= MAX_BODY:
            return self.send_json(413, {"error": "Image request is too large"})
        if not GATE.acquire(blocking=False):
            return self.send_json(429, {"error": "Image worker is busy"})
        try:
            self.connection.settimeout(30)
            body = self.rfile.read(size)
            if len(body) != size:
                raise ValueError("Incomplete image body")
            result = remove_background(json.loads(body))
            self.send_json(200, {"ok": True, **result})
        except (ValueError, OSError, KeyError, Image.DecompressionBombError) as error:
            self.send_json(422, {"error": str(error)[:250]})
        except Exception:
            self.send_json(503, {"error": "Segmentation could not be completed"})
        finally:
            GATE.release()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--port", type=int, default=8091)
    args = parser.parse_args()
    if args.serve:
        session()  # Fail startup if the pinned weights cannot be loaded.
        ThreadingHTTPServer((os.environ.get("DESIGN_IMAGE_BIND", "127.0.0.1"), args.port), Handler).serve_forever()
    else:
        try:
            data = sys.stdin.buffer.read(MAX_BODY + 1)
            if len(data) > MAX_BODY:
                raise ValueError("Image request is too large")
            print(json.dumps({"ok": True, **remove_background(json.loads(data))}))
        except Exception as error:
            print(json.dumps({"ok": False, "error": {"code": "DESIGN_CUTOUT", "message": str(error)[:250]}}))
            sys.exit(1)
