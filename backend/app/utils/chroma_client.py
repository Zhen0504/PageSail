"""ChromaDB client helpers for local persistent vector store."""

from __future__ import annotations

import chromadb
from chromadb.api.models.Collection import Collection

from app.core.config import settings

DEFAULT_COLLECTION_NAME = "readverse_chunks_qwen_v4_2048"


def get_chroma_client() -> chromadb.PersistentClient:
    """Create a persistent ChromaDB client."""
    return chromadb.PersistentClient(path=settings.chroma_persist_path)


def get_or_create_collection(collection_name: str | None = None) -> Collection:
    """Get or create a collection used by ReadVerse."""
    client = get_chroma_client()
    name = (
        collection_name
        or settings.chroma_collection_name
        or DEFAULT_COLLECTION_NAME
    )
    return client.get_or_create_collection(name=name)
