"""Pydantic schemas for Reader QA API."""

from typing import Literal

from pydantic import BaseModel, Field

RagHitSource = Literal["bm25_local", "on_device_vector", "cloud", "local"]
ReaderQaAnswerLength = Literal["brief", "standard", "detailed"]
ReaderQaEvidenceDensity = Literal["light", "standard", "dense"]
ReaderQaActionMode = Literal["freeform", "explain", "example", "challenge"]


class ReaderQaRagHit(BaseModel):
    doc_id: str
    content: str
    score: float = Field(default=0.0, ge=0.0, le=1.0)
    rag_hit_source: RagHitSource | None = None
    chunk_id: str | None = None
    section_title: str | None = None
    content_type: str | None = None


class ReaderQaRequest(BaseModel):
    question: str = Field(min_length=1, max_length=240)
    current_doc_id: str = Field(min_length=1)
    current_paragraph_id: str = Field(min_length=1, max_length=20)
    current_paragraph_text: str = Field(min_length=1, max_length=1200)
    # 上限与 service 实际消费对齐：reader_qa_service 仅取 neighbor_paragraphs[:2]、rag_hits[:3]，
    # 上限设为相同值，避免“多传被静默丢弃”的契约误导（前端也仅发送 2 / 3 条）。改上限须同步两侧。
    neighbor_paragraphs: list[str] = Field(default_factory=list, max_length=2)
    rag_hits: list[ReaderQaRagHit] = Field(default_factory=list, max_length=3)
    answer_length: ReaderQaAnswerLength = "standard"
    evidence_density: ReaderQaEvidenceDensity = "standard"
    action_mode: ReaderQaActionMode = "freeform"


class ReaderQaSource(BaseModel):
    source_type: str
    doc_id: str
    title: str
    snippet: str
    rag_hit_source: RagHitSource | None = None


class ReaderQaResponse(BaseModel):
    answer: str
    sources: list[ReaderQaSource]
    used_rag: bool
    degraded_note: str | None = None
