import unittest
from unittest.mock import patch

from app.utils import oss_client


class _DeleteResult:
    status = 204


class _FakeBucket:
    def __init__(self):
        self.deleted_keys = []

    def delete_object(self, object_key):
        self.deleted_keys.append(object_key)
        return _DeleteResult()


class OssClientTest(unittest.TestCase):
    def setUp(self) -> None:
        self._old_bucket = oss_client.settings.oss_bucket
        self._old_endpoint = oss_client.settings.oss_endpoint
        oss_client.settings.oss_bucket = "readverse"
        oss_client.settings.oss_endpoint = "https://oss-cn.test"

    def tearDown(self) -> None:
        oss_client.settings.oss_bucket = self._old_bucket
        oss_client.settings.oss_endpoint = self._old_endpoint

    def test_extract_object_key_accepts_current_bucket_and_prefix(self):
        object_key = oss_client.extract_object_key_from_public_url(
            "https://readverse.oss-cn.test/podcasts/device-1/audio.mp3",
            allowed_prefix="podcasts/device-1/",
        )

        self.assertEqual(object_key, "podcasts/device-1/audio.mp3")

    def test_extract_object_key_rejects_external_host(self):
        object_key = oss_client.extract_object_key_from_public_url(
            "https://example.com/podcasts/device-1/audio.mp3",
            allowed_prefix="podcasts/device-1/",
        )

        self.assertIsNone(object_key)

    def test_extract_object_key_rejects_wrong_device_prefix(self):
        object_key = oss_client.extract_object_key_from_public_url(
            "https://readverse.oss-cn.test/podcasts/device-2/audio.mp3",
            allowed_prefix="podcasts/device-1/",
        )

        self.assertIsNone(object_key)

    def test_delete_file_by_public_url_deletes_extracted_object_key(self):
        fake_bucket = _FakeBucket()

        with patch.object(oss_client, "_bucket", return_value=fake_bucket):
            deleted = oss_client.delete_file_by_public_url(
                "https://readverse.oss-cn.test/podcasts/device-1/audio.mp3",
                allowed_prefix="podcasts/device-1/",
            )

        self.assertTrue(deleted)
        self.assertEqual(fake_bucket.deleted_keys, ["podcasts/device-1/audio.mp3"])

    def test_delete_file_by_object_key_rejects_wrong_prefix(self):
        fake_bucket = _FakeBucket()

        with patch.object(oss_client, "_bucket", return_value=fake_bucket):
            deleted = oss_client.delete_file_by_object_key(
                "podcasts/device-2/audio.mp3",
                allowed_prefix="podcasts/device-1/",
            )

        self.assertFalse(deleted)
        self.assertEqual(fake_bucket.deleted_keys, [])


if __name__ == "__main__":
    unittest.main()
