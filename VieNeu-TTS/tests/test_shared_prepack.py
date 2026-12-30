"""Offline guards for the optional Apple Silicon FP32 backend."""

import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from vieneu._v3_turbo_engine import shared_prepack as shared


class PrepackTests(unittest.TestCase):
    def test_experiment_is_off_by_default(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertIsNone(shared.try_shared(None, 4))
            self.assertIsNone(shared.mapped_embedding(None))

    def test_disable_bypasses_both_paths(self):
        with patch.dict(os.environ, VIENEU_SHARED_PREPACK="0"):
            self.assertIsNone(shared.try_shared(None, 4))
            self.assertIsNone(shared.mapped_embedding(None))

    def test_manifest_matches_the_pinned_backbone(self):
        manifest = Path(shared.__file__).with_name("fp32_matrices.json").read_bytes()
        self.assertEqual(hashlib.sha256(manifest).hexdigest(), shared._MATRIX_DIGEST)
        entries = json.loads(manifest)
        self.assertEqual(len(entries), 84)
        for i in (0, 1):
            self.assertEqual(len(set(r[i] for r in entries)), 84)
        offset = 82944
        for pre, dec, start, rows, width in entries:
            self.assertNotEqual(pre, dec)
            self.assertEqual(start, offset)
            offset += rows * width * 4
        self.assertEqual(offset, 415319040)

    def test_unknown_model_preserves_standard_sessions(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.dict(os.environ, VIENEU_SHARED_PREPACK="1"),
        ):
            folder = Path(tmp)
            for name in shared._HASHES:
                (folder / name).write_bytes(b"different")
            self.assertIsNone(shared.try_shared(folder, 4))
            self.assertIsNone(shared.mapped_embedding(folder / "vieneu_prefill.onnx"))

    def test_native_library_and_source_are_the_reviewed_pair(self):
        folder = Path(shared.__file__).parent
        if not (folder / "shared_prepack.cpp").is_file():
            self.skipTest("source checkout only")
        self.assertEqual(shared._digest(folder / "apple_arm64/_vieneu_shared.so"), shared._BRIDGE)
        self.assertEqual(shared._digest(folder / "shared_prepack.cpp"),
                         "a6cd036bbcfd77d6cc1c54257146a751fe6fe5a830c3bb442397ab2334b2aec3")

    def test_outputs_keep_the_native_pair_alive(self):
        if shared.platform.system() != "Darwin" or shared.platform.machine() != "arm64":
            self.skipTest("optional Apple Silicon integration")
        if not (Path(shared.__file__).parent / "apple_arm64/_vieneu_shared.so").is_file():
            self.skipTest("native module is optional")
        roots = list(Path("models/hf/hub").glob("*Vie*/snapshots/61b85e3*/onnx_update"))
        if not roots:
            self.skipTest("offline model not installed")
        import numpy as np

        with patch.dict(os.environ, VIENEU_SHARED_PREPACK="1"):
            pair = shared.try_shared(roots[0], 4)
            self.assertIsNotNone(pair)
            output = pair[0].run(
                None, {"inputs_embeds": np.ones((1, 32, 768), dtype=np.float32)}
            )
            with self.assertRaises(ValueError):
                pair[0].run(
                    None, {"inputs_embeds": np.ones((1, 32, 768), dtype=np.float64)}
                )
            expected = output[0].copy()
            del pair
            np.testing.assert_array_equal(output[0], expected)
