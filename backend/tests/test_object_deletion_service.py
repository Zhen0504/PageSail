import unittest
from unittest.mock import patch

from app.core.scoped_db import scoped_client
from app.services import object_deletion_service as service
from app.utils import oss_client


_DEVICE = "device-1"
_OTHER_DEVICE = "device-2"


class _Result:
    def __init__(self, data):
        self.data = data


class _TableQuery:
    def __init__(self, rows):
        self._rows = rows
        self._op = "select"
        self._payload = None
        self._filters = []
        self._limit = None

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload, *_args, **_kwargs):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload, *_args, **_kwargs):
        self._op = "update"
        self._payload = payload
        return self

    def eq(self, key, value):
        self._filters.append((key, str(value)))
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, value):
        self._limit = int(value)
        return self

    def _matches(self):
        matches = [
            row
            for row in self._rows
            if all(str(row.get(key)) == value for key, value in self._filters)
        ]
        if self._limit is not None:
            matches = matches[: self._limit]
        return matches

    def execute(self):
        if self._op == "insert":
            payload = dict(self._payload)
            if "id" not in payload:
                payload["id"] = f"task-{len(self._rows) + 1}"
            self._rows.append(payload)
            return _Result([dict(payload)])
        if self._op == "update":
            updated = []
            for row in self._matches():
                row.update(self._payload)
                updated.append(dict(row))
            return _Result(updated)
        return _Result([dict(row) for row in self._matches()])


class _FakeDb:
    def __init__(self):
        self.tables = {service.PENDING_OBJECT_DELETIONS_TABLE: []}

    def table(self, name):
        return _TableQuery(self.tables.setdefault(name, []))


class ObjectDeletionServiceTest(unittest.TestCase):
    def setUp(self) -> None:
        self._old_bucket = oss_client.settings.oss_bucket
        self._old_endpoint = oss_client.settings.oss_endpoint
        oss_client.settings.oss_bucket = "readverse"
        oss_client.settings.oss_endpoint = "https://oss-cn.test"

    def tearDown(self) -> None:
        oss_client.settings.oss_bucket = self._old_bucket
        oss_client.settings.oss_endpoint = self._old_endpoint

    def test_enqueue_persists_safe_bucket_url_with_device_scope(self):
        db = _FakeDb()
        client = scoped_client(db, _DEVICE)

        enqueued = service.enqueue_pending_object_deletion_from_public_url(
            client=client,
            device_uuid=_DEVICE,
            object_url="https://readverse.oss-cn.test/podcasts/device-1/audio.mp3",
            allowed_prefix="podcasts/device-1/",
            source_type="document_podcast",
            source_id="pod-1",
            last_error=RuntimeError("oss down"),
        )

        self.assertTrue(enqueued)
        rows = db.tables[service.PENDING_OBJECT_DELETIONS_TABLE]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["device_uuid"], _DEVICE)
        self.assertEqual(rows[0]["object_key"], "podcasts/device-1/audio.mp3")
        self.assertEqual(rows[0]["status"], "pending")
        self.assertEqual(rows[0]["last_error"], "oss down")

    def test_enqueue_rejects_external_url(self):
        db = _FakeDb()
        client = scoped_client(db, _DEVICE)

        enqueued = service.enqueue_pending_object_deletion_from_public_url(
            client=client,
            device_uuid=_DEVICE,
            object_url="https://example.com/podcasts/device-1/audio.mp3",
            allowed_prefix="podcasts/device-1/",
            source_type="document_podcast",
            source_id="pod-1",
        )

        self.assertFalse(enqueued)
        self.assertEqual(db.tables[service.PENDING_OBJECT_DELETIONS_TABLE], [])

    def test_retry_marks_only_current_device_task_done(self):
        db = _FakeDb()
        rows = db.tables[service.PENDING_OBJECT_DELETIONS_TABLE]
        rows.extend(
            [
                {
                    "id": "task-1",
                    "device_uuid": _DEVICE,
                    "object_key": "podcasts/device-1/audio.mp3",
                    "allowed_prefix": "podcasts/device-1/",
                    "status": "pending",
                    "attempt_count": 0,
                },
                {
                    "id": "task-2",
                    "device_uuid": _OTHER_DEVICE,
                    "object_key": "podcasts/device-2/audio.mp3",
                    "allowed_prefix": "podcasts/device-2/",
                    "status": "pending",
                    "attempt_count": 0,
                },
            ]
        )
        client = scoped_client(db, _DEVICE)

        with patch.object(service, "delete_file_by_object_key", return_value=True) as mock_delete:
            stats = service.retry_pending_object_deletions(client=client, device_uuid=_DEVICE)

        self.assertEqual(stats["deleted"], 1)
        mock_delete.assert_called_once_with(
            "podcasts/device-1/audio.mp3",
            allowed_prefix="podcasts/device-1/",
        )
        self.assertEqual(rows[0]["status"], "done")
        self.assertEqual(rows[1]["status"], "pending")

    def test_retry_failure_keeps_pending_and_increments_attempt_count(self):
        db = _FakeDb()
        rows = db.tables[service.PENDING_OBJECT_DELETIONS_TABLE]
        rows.append(
            {
                "id": "task-1",
                "device_uuid": _DEVICE,
                "object_key": "podcasts/device-1/audio.mp3",
                "allowed_prefix": "podcasts/device-1/",
                "status": "pending",
                "attempt_count": 2,
            }
        )
        client = scoped_client(db, _DEVICE)

        with patch.object(service, "delete_file_by_object_key", side_effect=RuntimeError("oss down")):
            stats = service.retry_pending_object_deletions(client=client, device_uuid=_DEVICE)

        self.assertEqual(stats["failed"], 1)
        self.assertEqual(rows[0]["status"], "pending")
        self.assertEqual(rows[0]["attempt_count"], 3)
        self.assertEqual(rows[0]["last_error"], "oss down")


if __name__ == "__main__":
    unittest.main()
