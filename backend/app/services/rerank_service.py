"""Rerank provider helpers for RAG candidate ordering."""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from app.core.config import settings


@dataclass(frozen=True)
class RerankItem:
    index: int
    score: float


def _extract_rerank_results(payload: dict) -> list[RerankItem]:
    raw_results = payload.get("results")
    if raw_results is None and isinstance(payload.get("output"), dict):
        raw_results = payload["output"].get("results")
    if not isinstance(raw_results, list):
        raise RuntimeError(f"Unsupported rerank response format: {payload}")

    results: list[RerankItem] = []
    for item in raw_results:
        if not isinstance(item, dict):
            continue
        index = item.get("index")
        score = item.get("relevance_score")
        if isinstance(index, int) and isinstance(score, (int, float)):
            results.append(RerankItem(index=index, score=float(score)))
    return results


def rerank_texts(query: str, documents: list[str], top_n: int) -> list[RerankItem]:
    """Rerank candidate text snippets with the configured Qwen rerank endpoint."""
    if not settings.qwen_api_key:
        raise ValueError("QWEN_API_KEY is required for rerank requests")
    if not documents:
        return []

    payload = {
        "model": settings.qwen_rerank_model,
        "query": query,
        "documents": documents,
        "top_n": min(max(1, top_n), len(documents)),
        "instruct": settings.rag_rerank_instruct,
    }
    headers = {
        "Authorization": f"Bearer {settings.qwen_api_key}",
        "Content-Type": "application/json",
    }
    with httpx.Client(timeout=20.0, trust_env=settings.ai_trust_env_proxy) as client:
        response = client.post(settings.qwen_rerank_url, headers=headers, json=payload)
        response.raise_for_status()
        data = response.json()

    if isinstance(data, dict) and data.get("code"):
        raise RuntimeError(f"Qwen rerank API error: {data}")
    return _extract_rerank_results(data)
