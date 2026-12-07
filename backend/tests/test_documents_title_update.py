import unittest
from unittest.mock import patch

import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1 import documents as documents_api
from app.core.deps import get_device_uuid


_DOC_ID = "33333333-3333-3333-3333-333333333333"


class _FakeDocumentTable:
    def __init__(self, rows=None) -> None:
        self.update_payloads = []
        self.filters = {}
        self.rows = rows or []
        self.limit_count = None
        self.mode = ""

    def select(self, _fields):
        self.mode = "select"
        self.filters = {}
        self.limit_count = None
        return self

    def update(self, payload):
        self.mode = "update"
        self.update_payloads.append(payload)
        return self

    def eq(self, key, value):
        self.filters[key] = value
        return self

    def limit(self, count):
        self.limit_count = count
        return self

    def execute(self):
        if self.mode == "select":
            rows = [
                row
                for row in self.rows
                if all(str(row.get(key)) == str(value) for key, value in self.filters.items())
            ]
            if self.limit_count is not None:
                rows = rows[: self.limit_count]
            return type("Result", (), {"data": rows})()
        return type("Result", (), {"data": []})()


class _FakeSupabaseClient:
    def __init__(self, rows=None) -> None:
        self.document_table = _FakeDocumentTable(rows=rows)

    def table(self, name: str):
        if name != "documents":
            raise AssertionError(f"Unexpected table: {name}")
        return self.document_table


class _FakeChromaCollection:
    def __init__(self, ids=None, embeddings=None, documents=None, metadatas=None) -> None:
        self._ids = ids or []
        self._embeddings = embeddings or []
        self._documents = documents or []
        self._metadatas = metadatas or []
        self.update_calls = []

    def get(self, where=None, include=None, **_kwargs):
        # Mirror real Chroma: embeddings come back as a numpy array, not a list.
        return {
            "ids": list(self._ids),
            "embeddings": np.array(self._embeddings, dtype=float) if self._embeddings else [],
            "documents": list(self._documents),
            "metadatas": [dict(m) for m in self._metadatas],
        }

    def update(self, ids=None, embeddings=None, documents=None, metadatas=None, **_kwargs):
        self.update_calls.append(
            {"ids": ids, "embeddings": embeddings, "documents": documents, "metadatas": metadatas}
        )


def _document_row(**overrides):
    row = {
        "id": _DOC_ID,
        "device_uuid": "device-title-1",
        "title": "旧标题",
        "document_type": "text",
        "parse_status": "ready",
    }
    row.update(overrides)
    return row


class DocumentTitleUpdateTest(unittest.TestCase):
    def setUp(self) -> None:
        app = FastAPI()
        app.include_router(documents_api.router)
        app.dependency_overrides[get_device_uuid] = lambda: "device-title-1"
        self.client = TestClient(app)

    @patch.object(documents_api, "chunk_and_store")
    @patch.object(documents_api, "get_or_create_collection")
    @patch.object(documents_api, "get_supabase_client")
    def test_rename_refreshes_title_context_without_reembedding(
        self, mock_get_supabase_client, mock_get_collection, mock_chunk_and_store
    ):
        # WB-Q2 (方案 C): 改标题刷新 Chroma section_title + content，但复用原 embeddings（零重嵌）。
        mock_get_supabase_client.return_value = _FakeSupabaseClient(rows=[_document_row()])
        fake_collection = _FakeChromaCollection(
            ids=["d_chunk_0", "d_chunk_1", "d_chunk_2"],
            embeddings=[[0.1, 0.2], [0.3, 0.4], [0.5, 0.6]],
            documents=[
                "旧标题\n开头正文",
                "旧标题 > 小节\n小节正文",
                "独立大节\n无关正文",
            ],
            metadatas=[
                {"section_title": "旧标题", "doc_id": _DOC_ID},
                {"section_title": "旧标题 > 小节", "doc_id": _DOC_ID},
                {"section_title": "独立大节", "doc_id": _DOC_ID},
            ],
        )
        mock_get_collection.return_value = fake_collection

        response = self.client.patch(
            f"/api/v1/documents/{_DOC_ID}/title",
            json={"title": "新标题"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["vector_followup"], "title_synced")
        # 不重嵌入：从未调用 chunk_and_store / embed。
        mock_chunk_and_store.assert_not_called()

        self.assertEqual(len(fake_collection.update_calls), 1)
        call = fake_collection.update_calls[0]
        # 只更新带标题的块（chunk_2 的 section_title 不含旧标题 → 跳过）。
        self.assertEqual(call["ids"], ["d_chunk_0", "d_chunk_1"])
        self.assertEqual(
            call["documents"], ["新标题\n开头正文", "新标题 > 小节\n小节正文"]
        )
        self.assertEqual(
            [m["section_title"] for m in call["metadatas"]], ["新标题", "新标题 > 小节"]
        )
        # 关键：embeddings 原样回传，证明没有重算。
        self.assertEqual(call["embeddings"], [[0.1, 0.2], [0.3, 0.4]])

    @patch.object(documents_api, "chunk_and_store")
    @patch.object(documents_api, "get_or_create_collection")
    @patch.object(documents_api, "get_supabase_client")
    def test_rename_with_no_vectors_still_succeeds(
        self, mock_get_supabase_client, mock_get_collection, mock_chunk_and_store
    ):
        mock_get_supabase_client.return_value = _FakeSupabaseClient(rows=[_document_row()])
        fake_collection = _FakeChromaCollection()
        mock_get_collection.return_value = fake_collection

        response = self.client.patch(
            f"/api/v1/documents/{_DOC_ID}/title",
            json={"title": "新标题"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["vector_followup"], "title_synced")
        self.assertEqual(fake_collection.update_calls, [])
        mock_chunk_and_store.assert_not_called()

    @patch.object(documents_api, "get_supabase_client")
    def test_rename_with_unchanged_title_is_idempotent(self, mock_get_supabase_client):
        fake_client = _FakeSupabaseClient(rows=[_document_row()])
        mock_get_supabase_client.return_value = fake_client

        response = self.client.patch(
            f"/api/v1/documents/{_DOC_ID}/title",
            json={"title": "旧标题"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["vector_followup"], "skipped_unchanged")
        self.assertEqual(fake_client.document_table.update_payloads, [])

    @patch.object(documents_api, "get_supabase_client")
    def test_rename_missing_document_returns_404(self, mock_get_supabase_client):
        mock_get_supabase_client.return_value = _FakeSupabaseClient(rows=[])

        response = self.client.patch(
            f"/api/v1/documents/{_DOC_ID}/title",
            json={"title": "新标题"},
        )

        self.assertEqual(response.status_code, 404)

    @patch.object(documents_api, "get_supabase_client")
    def test_rename_empty_title_returns_400(self, mock_get_supabase_client):
        mock_get_supabase_client.return_value = _FakeSupabaseClient(rows=[_document_row()])

        response = self.client.patch(
            f"/api/v1/documents/{_DOC_ID}/title",
            json={"title": "   "},
        )

        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
