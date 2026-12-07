import unittest
from pathlib import Path


class DeviceAuthMigrationTest(unittest.TestCase):
    def test_device_auth_and_rls_migration_contains_tenant_policies(self):
        migration = Path(__file__).resolve().parents[1] / "migrations" / "010_device_auth_and_rls.sql"
        sql = migration.read_text(encoding="utf-8").lower()

        self.assertIn("create table if not exists public.device_auth", sql)
        for table in ("documents", "mind_sync_archives", "document_podcasts", "device_auth"):
            self.assertIn(f"alter table if exists public.{table} enable row level security", sql)
        self.assertIn("readverse_request_device_uuid", sql)
        self.assertIn("with check (device_uuid = public.readverse_request_device_uuid())", sql)
        self.assertIn("using (device_uuid = public.readverse_request_device_uuid())", sql)


if __name__ == "__main__":
    unittest.main()
