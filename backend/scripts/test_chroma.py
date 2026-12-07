"""Quest 1.3 ChromaDB insert/query test with fake vector."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sys

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.utils.chroma_client import get_or_create_collection


def main() -> None:
    now = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    doc_id = f"test-doc-{now}"

    # Keep Quest 1.3 fake vectors isolated from real embedding collections.
    collection = get_or_create_collection(collection_name="readverse_fake_vectors")
    collection.add(
        ids=[doc_id],
        embeddings=[[0.1, 0.2, 0.3, 0.4]],
        documents=["ReadVerse fake vector document for Quest 1.3"],
        metadatas=[
            {
                "device_uuid": "test-device-uuid",
                "source": "quest-1.3-script",
                "created_at": now,
            }
        ],
    )

    result = collection.query(
        query_embeddings=[[0.1, 0.2, 0.29, 0.41]],
        n_results=1,
    )

    matched_id = result["ids"][0][0]
    matched_metadata = result["metadatas"][0][0]

    print(f"[OK] Matched doc id: {matched_id}")
    print(f"[OK] Metadata: {matched_metadata}")


if __name__ == "__main__":
    main()
