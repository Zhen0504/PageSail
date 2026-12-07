"""Seed deterministic RAG evaluation documents into Chroma.

This script writes only vector chunks for the given device_uuid. It does not
create Supabase documents, so it is safe for local evaluation baselines.

Usage:
  .venv/bin/python scripts/seed_rag_eval_docs.py
  .venv/bin/python scripts/seed_rag_eval_docs.py --execute --device-uuid rag-eval-local --confirm-device-uuid rag-eval-local
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import sys
from typing import Any


BACKEND_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SEED_DOCS_PATH = BACKEND_ROOT / "tests" / "fixtures" / "rag_eval_seed_docs.json"

if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from scripts.safety import validate_destructive_confirmation


@dataclass(frozen=True)
class RagEvalSeedDoc:
    doc_id: str
    title: str
    markdown: str
    source_url: str


def _read_str(raw: dict[str, Any], key: str, *, required: bool = True) -> str:
    value = str(raw.get(key, "")).strip()
    if required and not value:
        raise ValueError(f"Seed doc field is required: {key}")
    return value


def load_seed_docs(path: Path) -> tuple[RagEvalSeedDoc, ...]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    raw_docs = payload.get("docs")
    if not isinstance(raw_docs, list):
        raise ValueError("RAG eval seed fixture must contain a docs list")

    docs: list[RagEvalSeedDoc] = []
    seen_doc_ids: set[str] = set()
    for raw in raw_docs:
        if not isinstance(raw, dict):
            raise ValueError("Each RAG eval seed doc must be an object")
        doc_id = _read_str(raw, "doc_id")
        if doc_id in seen_doc_ids:
            raise ValueError(f"Duplicate seed doc_id: {doc_id}")
        seen_doc_ids.add(doc_id)
        docs.append(
            RagEvalSeedDoc(
                doc_id=doc_id,
                title=_read_str(raw, "title"),
                markdown=_read_str(raw, "markdown"),
                source_url=_read_str(raw, "source_url", required=False) or f"local://rag_eval/{doc_id}",
            )
        )
    return tuple(docs)


def delete_seed_vectors(*, device_uuid: str, doc_ids: set[str]) -> int:
    from app.utils.chroma_client import get_or_create_collection

    collection = get_or_create_collection()
    existing = collection.get(where={"device_uuid": device_uuid}, include=["metadatas"])
    ids = existing.get("ids") or []
    metadatas = existing.get("metadatas") or []
    delete_ids: list[str] = []
    for idx, chunk_id in enumerate(ids):
        metadata = metadatas[idx] if idx < len(metadatas) and isinstance(metadatas[idx], dict) else {}
        if str(metadata.get("doc_id", "")).strip() in doc_ids:
            delete_ids.append(str(chunk_id))
    if delete_ids:
        collection.delete(ids=delete_ids)
    return len(delete_ids)


def seed_docs(*, docs: tuple[RagEvalSeedDoc, ...], device_uuid: str, reset: bool) -> dict[str, int]:
    from app.services.vectorizer_service import chunk_and_store

    doc_ids = {doc.doc_id for doc in docs}
    deleted = delete_seed_vectors(device_uuid=device_uuid, doc_ids=doc_ids) if reset else 0
    chunk_count = 0
    for doc in docs:
        markdown_text = doc.markdown
        if not markdown_text.lstrip().startswith("#"):
            markdown_text = f"# {doc.title}\n\n{markdown_text}"
        result = chunk_and_store(
            markdown_text=markdown_text,
            device_uuid=device_uuid,
            doc_id=doc.doc_id,
            source_url=doc.source_url,
        )
        chunk_count += int(result["chunk_count"])
        print(f"[SEED] doc_id={doc.doc_id} chunks={result['chunk_count']}")
    return {
        "docs": len(docs),
        "chunks": chunk_count,
        "deleted_chunks": deleted,
    }


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Seed deterministic RAG eval docs into Chroma.")
    parser.add_argument("--fixture", type=Path, default=DEFAULT_SEED_DOCS_PATH)
    parser.add_argument("--device-uuid", default="rag-eval-local")
    parser.add_argument("--dry-run", action="store_true", help="Compatibility flag; dry-run is the default.")
    parser.add_argument("--execute", action="store_true", help="Write vectors after explicit device confirmation.")
    parser.add_argument(
        "--confirm-device-uuid",
        default="",
        help="Must exactly match --device-uuid when --execute is used.",
    )
    parser.add_argument(
        "--no-reset",
        action="store_true",
        help="Do not remove existing chunks for the same seed doc_ids before upserting.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    docs = load_seed_docs(args.fixture)
    print(f"[PLAN] docs={len(docs)} device_uuid={args.device_uuid}")
    for doc in docs:
        print(f"[PLAN] {doc.doc_id} title={doc.title}")
    if args.dry_run or not args.execute:
        print("[DRY_RUN] pass --execute with --confirm-device-uuid to write vectors")
        return 0
    try:
        validate_destructive_confirmation(
            device_uuid=args.device_uuid,
            confirm_device_uuid=args.confirm_device_uuid,
            operation="seed_rag_eval_docs --execute",
        )
    except ValueError as exc:
        print(f"[ERROR] {exc}")
        return 2
    result = seed_docs(docs=docs, device_uuid=args.device_uuid, reset=not args.no_reset)
    print(
        "[DONE] docs={docs} chunks={chunks} deleted_chunks={deleted_chunks}".format(
            **result,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
