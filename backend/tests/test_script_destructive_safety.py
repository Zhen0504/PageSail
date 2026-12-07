import io
import unittest
from unittest.mock import patch

from scripts import accept_organic_rag_quality
from scripts import import_web_cleaning_samples
from scripts import seed_rag_eval_docs
from scripts.safety import validate_destructive_confirmation


class ScriptDestructiveSafetyTest(unittest.TestCase):
    def test_confirmation_requires_exact_device_uuid(self):
        validate_destructive_confirmation(
            device_uuid="test-device",
            confirm_device_uuid="test-device",
            operation="op",
        )
        with self.assertRaisesRegex(ValueError, "requires --confirm-device-uuid"):
            validate_destructive_confirmation(
                device_uuid="test-device",
                confirm_device_uuid="",
                operation="op",
            )
        with self.assertRaisesRegex(ValueError, "confirmation mismatch"):
            validate_destructive_confirmation(
                device_uuid="test-device",
                confirm_device_uuid="other-device",
                operation="op",
            )

    def test_seed_rag_eval_defaults_to_dry_run(self):
        stdout = io.StringIO()
        with patch("sys.stdout", stdout), patch.object(seed_rag_eval_docs, "seed_docs") as mock_seed:
            exit_code = seed_rag_eval_docs.main([])

        self.assertEqual(exit_code, 0)
        self.assertIn("[DRY_RUN]", stdout.getvalue())
        mock_seed.assert_not_called()

    def test_seed_rag_eval_execute_requires_matching_confirmation(self):
        stdout = io.StringIO()
        with patch("sys.stdout", stdout), patch.object(seed_rag_eval_docs, "seed_docs") as mock_seed:
            exit_code = seed_rag_eval_docs.main(["--execute", "--device-uuid", "device-a"])

        self.assertEqual(exit_code, 2)
        self.assertIn("--confirm-device-uuid device-a", stdout.getvalue())
        mock_seed.assert_not_called()

    def test_seed_rag_eval_execute_with_confirmation_runs_seed(self):
        stdout = io.StringIO()
        with patch("sys.stdout", stdout), patch.object(seed_rag_eval_docs, "seed_docs") as mock_seed:
            mock_seed.return_value = {"docs": 1, "chunks": 2, "deleted_chunks": 0}
            exit_code = seed_rag_eval_docs.main(
                [
                    "--execute",
                    "--device-uuid",
                    "device-a",
                    "--confirm-device-uuid",
                    "device-a",
                    "--no-reset",
                ]
            )

        self.assertEqual(exit_code, 0)
        mock_seed.assert_called_once()

    def test_import_web_cleaning_defaults_to_dry_run(self):
        stdout = io.StringIO()
        with (
            patch("sys.stdout", stdout),
            patch.object(import_web_cleaning_samples, "get_supabase_client") as mock_db,
            patch.object(import_web_cleaning_samples, "TestClient") as mock_test_client,
        ):
            exit_code = import_web_cleaning_samples.main([])

        self.assertEqual(exit_code, 0)
        self.assertIn("[DRY_RUN]", stdout.getvalue())
        mock_db.assert_not_called()
        mock_test_client.assert_not_called()

    def test_import_web_cleaning_execute_requires_matching_confirmation(self):
        stdout = io.StringIO()
        with (
            patch("sys.stdout", stdout),
            patch.object(import_web_cleaning_samples, "get_supabase_client") as mock_db,
            patch.object(import_web_cleaning_samples, "TestClient") as mock_test_client,
        ):
            exit_code = import_web_cleaning_samples.main(["--execute", "--device-uuid", "device-a"])

        self.assertEqual(exit_code, 2)
        self.assertIn("--confirm-device-uuid device-a", stdout.getvalue())
        mock_db.assert_not_called()
        mock_test_client.assert_not_called()

    def test_accept_organic_reset_requires_matching_confirmation_before_clear(self):
        stdout = io.StringIO()
        with (
            patch("sys.stdout", stdout),
            patch.object(accept_organic_rag_quality, "_disable_env_proxy", return_value={}),
            patch.object(accept_organic_rag_quality, "get_supabase_client"),
            patch.object(accept_organic_rag_quality, "_clear_device_data") as mock_clear,
        ):
            exit_code = accept_organic_rag_quality.main(
                [
                    "--reset",
                    "--device-uuid",
                    "device-a",
                    "--report",
                    "/tmp/readverse-script-safety-report.md",
                    "--json-output",
                    "/tmp/readverse-script-safety-report.json",
                    "--local-cases-output",
                    "/tmp/readverse-script-safety-local-cases.json",
                ]
            )

        self.assertEqual(exit_code, 2)
        self.assertIn("--confirm-device-uuid device-a", stdout.getvalue())
        mock_clear.assert_not_called()


if __name__ == "__main__":
    unittest.main()
