"""CLI for Quest 3.2: chunk markdown and store embeddings into ChromaDB."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.services.vectorizer_service import chunk_and_store


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ReadVerse Quest 3.2 vectorizer")
    parser.add_argument("input", help="Markdown file path or raw text when --raw is provided")
    parser.add_argument("--device-uuid", required=True, help="Anonymous device UUID")
    parser.add_argument("--doc-id", default="", help="Optional document id")
    parser.add_argument("--source-url", default="", help="Original source URL")
    parser.add_argument("--raw", action="store_true", help="Treat input argument as raw text")
    return parser.parse_args()


def load_text(input_value: str, is_raw: bool) -> str:
    if is_raw:
        return input_value

    path = Path(input_value)
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {path}")
    return path.read_text(encoding="utf-8")


def main() -> None:
    args = parse_args()
    text = load_text(args.input, args.raw)

    result = chunk_and_store(
        markdown_text=text,
        device_uuid=args.device_uuid,
        doc_id=args.doc_id or None,
        source_url=args.source_url,
    )

    print(f"[OK] doc_id: {result['doc_id']}")
    print(f"[OK] chunk_count: {result['chunk_count']}")
    print(f"[OK] collection_count: {result['collection_count']}")


if __name__ == "__main__":
    main()
