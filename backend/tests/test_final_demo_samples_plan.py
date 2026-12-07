from __future__ import annotations

import importlib.util
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch


ROOT_DIR = Path(__file__).resolve().parents[2]
SCRIPT_PATH = ROOT_DIR / "backend" / "scripts" / "plan_final_demo_samples.py"


def load_script_module():
    spec = importlib.util.spec_from_file_location("plan_final_demo_samples", SCRIPT_PATH)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["plan_final_demo_samples"] = module
    spec.loader.exec_module(module)
    return module


class FinalDemoSamplesPlanTest(unittest.TestCase):
    def test_required_demo_plan_is_read_only_and_covers_core_samples(self) -> None:
        module = load_script_module()

        samples = module.build_plan(include_optional=False)
        sample_ids = {sample.sample_id for sample in samples}

        self.assertEqual(len(samples), 8)
        self.assertIn("DEMO-TEXT-01", sample_ids)
        self.assertIn("DEMO-MD-01", sample_ids)
        self.assertIn("DEMO-VOICE-01", sample_ids)
        self.assertIn("DEMO-WEB-READY-01", sample_ids)
        self.assertIn("DEMO-WEB-DEGRADED-01", sample_ids)
        self.assertIn("DEMO-RAG-01", sample_ids)
        self.assertIn("DEMO-LOCAL-RAG-01", sample_ids)
        self.assertIn("DEMO-TTS-01", sample_ids)
        self.assertTrue(all(sample.writes_remote is False for sample in samples))

    def test_optional_demo_plan_can_be_included_for_full_rehearsal(self) -> None:
        module = load_script_module()

        samples = module.build_plan(include_optional=True)
        summary = module.summarize(samples)

        self.assertEqual(summary["required"], 8)
        self.assertEqual(summary["optional"], 5)
        self.assertEqual(summary["writes_remote"], 0)
        self.assertTrue(any(sample.sample_id == "DEMO-OFFLINE-01" for sample in samples))
        self.assertTrue(any(sample.sample_id == "DEMO-RESOURCE-01" for sample in samples))

    def test_json_output_is_machine_readable(self) -> None:
        module = load_script_module()

        stdout = io.StringIO()
        with patch("sys.stdout", stdout):
            exit_code = module.main(["--device-uuid", "demo-device", "--include-optional", "--json"])
        payload = json.loads(stdout.getvalue())

        self.assertEqual(exit_code, 0)
        self.assertEqual(payload["device_uuid"], "demo-device")
        self.assertEqual(payload["summary"]["required"], 8)
        self.assertEqual(payload["summary"]["optional"], 5)
        self.assertEqual(payload["summary"]["writes_remote"], 0)
        self.assertEqual(payload["samples"][0]["sample_id"], "DEMO-TEXT-01")


if __name__ == "__main__":
    unittest.main()
