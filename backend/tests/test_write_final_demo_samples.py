from __future__ import annotations

import importlib.util
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch


ROOT_DIR = Path(__file__).resolve().parents[2]
SCRIPT_PATH = ROOT_DIR / "backend" / "scripts" / "write_final_demo_samples.py"
SCRIPTS_DIR = ROOT_DIR / "backend" / "scripts"

if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))


def load_script_module():
    spec = importlib.util.spec_from_file_location("write_final_demo_samples", SCRIPT_PATH)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["write_final_demo_samples"] = module
    spec.loader.exec_module(module)
    return module


class WriteFinalDemoSamplesTest(unittest.TestCase):
    def test_dry_run_required_plan_does_not_write_remote(self) -> None:
        module = load_script_module()

        stdout = io.StringIO()
        with patch("sys.stdout", stdout):
            exit_code = module.main(["--device-uuid", "final-demo"])
        output = stdout.getvalue()

        self.assertEqual(exit_code, 0)
        self.assertIn("mode=DRY-RUN", output)
        self.assertIn("writes_remote=0", output)
        self.assertIn("DEMO-TEXT-01", output)
        self.assertIn("DEMO-WEB-READY-01", output)

    def test_dry_run_json_reports_skipped_inputs_and_zero_writes(self) -> None:
        module = load_script_module()

        stdout = io.StringIO()
        with patch("sys.stdout", stdout):
            exit_code = module.main(["--device-uuid", "final-demo", "--include-optional", "--json"])
        payload = json.loads(stdout.getvalue())

        self.assertEqual(exit_code, 0)
        self.assertEqual(payload["mode"], "dry-run")
        self.assertEqual(payload["summary"]["writes_remote"], 0)
        self.assertEqual(payload["plan_summary"]["required"], 8)
        self.assertEqual(payload["plan_summary"]["optional"], 5)
        skipped = {action["sample_id"] for action in payload["actions"] if action["status"] == "skipped"}
        self.assertIn("DEMO-VOICE-01", skipped)
        self.assertIn("DEMO-TTS-01", skipped)

    def test_tts_is_planned_when_generate_tts_is_enabled(self) -> None:
        module = load_script_module()
        samples = module.build_plan(include_optional=False)
        tts_sample = next(sample for sample in samples if sample.sample_id == "DEMO-TTS-01")

        action = module.plan_action(tts_sample, voice_file=None, generate_tts=True)

        self.assertEqual(action.status, "planned")
        self.assertEqual(action.operation, "generate_document_podcast")


if __name__ == "__main__":
    unittest.main()
