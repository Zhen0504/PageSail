import unittest

from app.services import background_job_service as service


_DEVICE = "11111111-1111-1111-1111-111111111111"


class _Result:
    def __init__(self, data):
        self.data = data


class _Query:
    def __init__(self, db, table):
        self._db = db
        self._table = table
        self._op = "select"
        self._payload = None
        self._filters = []
        self._in_filters = []
        self._lt_filters = []
        self._order = None
        self._order_desc = False
        self._limit = None

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, column, value):
        self._filters.append((column, str(value)))
        return self

    def in_(self, column, values):
        self._in_filters.append((column, {str(value) for value in values}))
        return self

    def lt(self, column, value):
        self._lt_filters.append((column, str(value)))
        return self

    def order(self, column, desc=False):
        self._order = column
        self._order_desc = bool(desc)
        return self

    def limit(self, value):
        self._limit = int(value)
        return self

    def _matches(self, row):
        if any(str(row.get(column)) != value for column, value in self._filters):
            return False
        if any(str(row.get(column)) not in values for column, values in self._in_filters):
            return False
        if any(str(row.get(column) or "") >= value for column, value in self._lt_filters):
            return False
        return True

    def execute(self):
        rows = self._db.tables.setdefault(self._table, [])
        if self._op == "insert":
            row = {
                "id": self._db.next_id(),
                **dict(self._payload or {}),
            }
            rows.append(row)
            return _Result([dict(row)])

        matches = [row for row in rows if self._matches(row)]
        if self._op == "update":
            for row in matches:
                row.update(self._payload or {})
            return _Result([dict(row) for row in matches])
        if self._op == "delete":
            self._db.tables[self._table] = [row for row in rows if not self._matches(row)]
            return _Result([dict(row) for row in matches])

        if self._order:
            matches = sorted(matches, key=lambda row: str(row.get(self._order) or ""), reverse=self._order_desc)
        if self._limit is not None:
            matches = matches[: self._limit]
        return _Result([dict(row) for row in matches])


class _FakeDB:
    def __init__(self, seed=None):
        self.tables = {key: [dict(row) for row in value] for key, value in (seed or {}).items()}
        self._counter = 0

    def next_id(self):
        self._counter += 1
        return f"job-{self._counter}"

    def table(self, name):
        return _Query(self, name)


class _MissingTableDB:
    def table(self, _name):
        raise RuntimeError("table missing")


class BackgroundJobServiceTest(unittest.TestCase):
    def test_create_and_transition_background_job(self):
        db = _FakeDB()

        job_id = service.create_background_job(
            client=db,
            device_uuid=_DEVICE,
            job_type="document_parse",
            resource_id="doc-1",
            metadata={"source_file_name": "demo.md", "skip": None},
        )

        self.assertEqual(job_id, "job-1")
        row = db.tables["background_jobs"][0]
        self.assertEqual(row["status"], "pending")
        self.assertEqual(row["metadata"], {"source_file_name": "demo.md"})

        service.mark_background_job_processing(client=db, device_uuid=_DEVICE, job_id=job_id)
        self.assertEqual(row["status"], "processing")
        self.assertIsNotNone(row["started_at"])

        service.mark_background_job_ready(
            client=db,
            device_uuid=_DEVICE,
            job_id=job_id,
            metadata={"rag_status": "ready", "vector_chunk_count": 3},
        )
        self.assertEqual(row["status"], "ready")
        self.assertIsNone(row["error_code"])
        self.assertEqual(row["metadata"]["vector_chunk_count"], 3)

    def test_lookup_returns_latest_matching_job(self):
        db = _FakeDB(
            {
                "background_jobs": [
                    {
                        "id": "old",
                        "device_uuid": _DEVICE,
                        "job_type": "mind_sync",
                        "resource_id": "archive-1",
                        "status": "failed",
                        "created_at": "2026-01-01T00:00:00+00:00",
                    },
                    {
                        "id": "new",
                        "device_uuid": _DEVICE,
                        "job_type": "mind_sync",
                        "resource_id": "archive-1",
                        "status": "pending",
                        "created_at": "2026-01-02T00:00:00+00:00",
                    },
                ]
            }
        )

        job = service.get_latest_background_job(
            client=db,
            device_uuid=_DEVICE,
            job_type="mind_sync",
            resource_id="archive-1",
        )

        self.assertEqual(job["id"], "new")

    def test_reap_stale_jobs_marks_pending_and_processing_failed(self):
        db = _FakeDB(
            {
                "background_jobs": [
                    {
                        "id": "old-pending",
                        "device_uuid": _DEVICE,
                        "job_type": "document_podcast",
                        "resource_id": "pod-1",
                        "status": "pending",
                        "created_at": "2020-01-01T00:00:00+00:00",
                    },
                    {
                        "id": "old-ready",
                        "device_uuid": _DEVICE,
                        "job_type": "document_podcast",
                        "resource_id": "pod-2",
                        "status": "ready",
                        "created_at": "2020-01-01T00:00:00+00:00",
                    },
                ]
            }
        )

        service.mark_stale_background_jobs_failed(
            client=db,
            device_uuid=_DEVICE,
            job_type="document_podcast",
            stale_minutes=10,
            error_code="STALE",
            error_message="stale job",
        )

        rows = {row["id"]: row for row in db.tables["background_jobs"]}
        self.assertEqual(rows["old-pending"]["status"], "failed")
        self.assertEqual(rows["old-pending"]["error_code"], "STALE")
        self.assertEqual(rows["old-ready"]["status"], "ready")

    def test_claim_stale_background_jobs_for_replay_refreshes_heartbeat(self):
        db = _FakeDB(
            {
                "background_jobs": [
                    {
                        "id": "old-pending",
                        "device_uuid": _DEVICE,
                        "job_type": "mind_sync",
                        "resource_id": "archive-1",
                        "status": "pending",
                        "metadata": {"theme": "旧任务"},
                        "updated_at": "2020-01-01T00:00:00+00:00",
                        "created_at": "2020-01-01T00:00:00+00:00",
                    },
                    {
                        "id": "fresh-pending",
                        "device_uuid": _DEVICE,
                        "job_type": "mind_sync",
                        "resource_id": "archive-2",
                        "status": "pending",
                        "metadata": {},
                        "updated_at": "2999-01-01T00:00:00+00:00",
                        "created_at": "2999-01-01T00:00:00+00:00",
                    },
                ]
            }
        )

        claimed = service.claim_stale_background_jobs_for_replay(
            client=db,
            device_uuid=_DEVICE,
            job_type="mind_sync",
            stale_minutes=10,
        )

        self.assertEqual([row["id"] for row in claimed], ["old-pending"])
        rows = {row["id"]: row for row in db.tables["background_jobs"]}
        self.assertEqual(rows["old-pending"]["status"], "processing")
        self.assertEqual(rows["old-pending"]["metadata"]["replay_count"], 1)
        self.assertIn("replayed_at", rows["old-pending"]["metadata"])
        self.assertIsNotNone(rows["old-pending"]["heartbeat_at"])
        self.assertEqual(rows["fresh-pending"]["status"], "pending")

        second_claim = service.claim_stale_background_jobs_for_replay(
            client=db,
            device_uuid=_DEVICE,
            job_type="mind_sync",
            stale_minutes=10,
        )
        self.assertEqual(second_claim, [])

    def test_missing_table_is_best_effort(self):
        db = _MissingTableDB()

        self.assertIsNone(
            service.create_background_job(
                client=db,
                device_uuid=_DEVICE,
                job_type="document_parse",
                resource_id="doc-1",
            )
        )
        service.mark_background_job_processing(client=db, device_uuid=_DEVICE, job_id="job-1")
        service.mark_background_job_ready(client=db, device_uuid=_DEVICE, job_id="job-1")
        service.mark_background_job_failed(client=db, device_uuid=_DEVICE, job_id="job-1")


if __name__ == "__main__":
    unittest.main()
