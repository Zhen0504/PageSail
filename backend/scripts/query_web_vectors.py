"""Query Chroma chunks for one imported web document by doc_id."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.utils.chroma_client import get_or_create_collection


def query_doc_vectors(doc_id: str, device_uuid: str | None, limit: int) -> dict[str, Any]:
    collection = get_or_create_collection()
    result = collection.get(
        where={"doc_id": doc_id},
        include=["documents", "metadatas"],
    )
    ids = result.get("ids") or []
    docs = result.get("documents") or []
    metas = result.get("metadatas") or []

    chunks: list[dict[str, Any]] = []
    for index, chunk_id in enumerate(ids):
        metadata = metas[index] if index < len(metas) and isinstance(metas[index], dict) else {}
        if device_uuid and str(metadata.get("device_uuid", "")) != device_uuid:
            continue
        chunks.append(
            {
                "chunk_id": str(chunk_id),
                "doc_id": str(metadata.get("doc_id", "")),
                "device_uuid": str(metadata.get("device_uuid", "")),
                "chunk_index": metadata.get("chunk_index"),
                "source_url": metadata.get("source_url"),
                "section_title": metadata.get("section_title"),
                "content_type": metadata.get("content_type"),
                "preview": str(docs[index] if index < len(docs) else "")[:180].replace("\n", " "),
            }
        )

    chunks.sort(key=lambda item: int(item["chunk_index"] or 0))
    return {
        "collection_name": settings.chroma_collection_name,
        "doc_id": doc_id,
        "device_uuid": device_uuid,
        "chunk_count": len(chunks),
        "chunks": chunks[:limit],
    }


def _print_markdown(payload: dict[str, Any]) -> None:
    print(
        f"collection={payload['collection_name']} doc_id={payload['doc_id']} "
        f"device_uuid={payload['device_uuid'] or '*'} chunk_count={payload['chunk_count']}"
    )
    print("|#|chunk_id|source_url|section|type|preview|")
    print("|-:|---|---|---|---|---|")
    for index, chunk in enumerate(payload["chunks"], 1):
        print(
            f"|{index}|{chunk['chunk_id']}|{chunk['source_url'] or ''}|"
            f"{chunk['section_title'] or ''}|{chunk['content_type'] or ''}|{chunk['preview']}|"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description="Query Chroma chunks for an imported web doc_id.")
    parser.add_argument("--doc-id", required=True)
    parser.add_argument("--device-uuid")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("--json", action="store_true")
    parser.add_argument(
        "--expect-empty",
        action="store_true",
        help="Exit non-zero when chunks exist; useful for degraded/captcha/429 checks.",
    )
    args = parser.parse_args()

    payload = query_doc_vectors(args.doc_id, args.device_uuid, max(1, args.limit))
    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        _print_markdown(payload)
    if args.expect_empty and payload["chunk_count"] > 0:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
