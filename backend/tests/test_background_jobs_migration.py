import unittest
from pathlib import Path


class BackgroundJobsMigrationTest(unittest.TestCase):
    def test_background_jobs_migration_contains_rls_and_indexes(self):
        migration = Path(__file__).resolve().parents[1] / "migrations" / "012_create_background_jobs.sql"
        sql = migration.read_text(encoding="utf-8").lower()

        self.assertIn("create table if not exists public.background_jobs", sql)
        self.assertIn("job_type in ('document_parse', 'document_podcast', 'mind_sync')", sql)
        self.assertIn("status in ('pending', 'processing', 'ready', 'failed', 'cancelled')", sql)
        self.assertIn("idx_background_jobs_device_status_created", sql)
        self.assertIn("alter table if exists public.background_jobs enable row level security", sql)
        self.assertIn("with check (device_uuid = public.readverse_request_device_uuid())", sql)
        self.assertIn("using (device_uuid = public.readverse_request_device_uuid())", sql)


if __name__ == "__main__":
    unittest.main()
