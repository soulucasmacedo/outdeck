"""Offline preprocessing/contracts. A synthetic logit tensor is not an ML quality test."""
import base64
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import numpy as np
from PIL import Image
import worker


class Engine:
    def __init__(self, uniform=False):
        self.calls = 0
        self.uniform = uniform

    def get_inputs(self):
        return [type("Input", (), {"name": "input"})()]

    def run(self, outputs, inputs):
        self.calls += 1
        tensor = inputs["input"]
        assert tensor.shape == (1, 3, 1024, 1024) and tensor.dtype == np.float32
        result = np.full((1, 1, 16, 16), -10, dtype=np.float32)
        if not self.uniform:
            result[:, :, 3:14, 4:12] = 10
        return [result]


def request(alpha=False):
    image = Image.new("RGBA", (80, 100), (80, 140, 190, 255))
    if alpha:
        image.putpixel((40, 50), (80, 140, 190, 0))
    data = io.BytesIO()
    image.save(data, format="PNG")
    return {"image": base64.b64encode(data.getvalue()).decode()}


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.engine = Engine()
        self.previous = worker.SESSION
        worker.SESSION = self.engine

    def tearDown(self):
        worker.SESSION = self.previous

    def test_real_alpha_png_retains_source_colors_and_foreground_bounds(self):
        result = worker.remove_background(request())
        image = Image.open(io.BytesIO(base64.b64decode(result["png"])))
        self.assertEqual(image.size, (80, 100))
        self.assertEqual(image.mode, "RGBA")
        self.assertEqual(image.getpixel((0, 0))[3], 0)
        self.assertEqual(image.getpixel((40, 50)), (80, 140, 190, 255))
        self.assertGreater(result["transparent_fraction"], .4)
        self.assertGreater(result["foreground_bounds"]["x"], 0)
        self.assertEqual(result["model_sha256"], worker.MODEL["sha256"])
        self.assertEqual(self.engine.calls, 1)

    def test_transparent_padding_does_not_bypass_segmentation_and_source_alpha_survives(self):
        result = worker.remove_background(request(alpha=True))
        image = Image.open(io.BytesIO(base64.b64decode(result["png"])))
        self.assertEqual(self.engine.calls, 1)
        self.assertEqual(image.getpixel((40, 50))[3], 0)
        self.assertEqual(image.getpixel((0, 0))[3], 0)

    def test_invalid_inputs_and_unusable_mattes_are_errors(self):
        for value in [{"url": "https://example.invalid/private"}, [], {"image": "not base64"}, {**request(), "erode": 3}, {**request(), "feather": float("nan")}]:
            with self.assertRaises((ValueError, TypeError)):
                worker.remove_background(value)
        worker.SESSION = Engine(uniform=True)
        with self.assertRaisesRegex(ValueError, "usable subject"):
            worker.remove_background(request())

    def test_invalid_model_is_rejected_before_loading_an_inference_runtime(self):
        worker.SESSION = None
        with tempfile.TemporaryDirectory(prefix="outdeck-model-integrity-") as folder:
            (Path(folder) / worker.MODEL["filename"]).write_bytes(b"not a model")
            with patch.dict(os.environ, {"DESIGN_IMAGE_MODEL_ROOT": folder}):
                with self.assertRaisesRegex(ValueError, "integrity"):
                    worker.session()


if __name__ == "__main__":
    unittest.main()
