"""Reader QA API for in-reader concise question answering."""

from collections.abc import Iterator
import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from app.core.config import settings
from app.core.db import get_supabase_client
from app.core.deps import ensure_uuid, get_device_uuid
from app.core.errors import internal_error, sse_error_payload
from app.core.rate_limit import enforce_paid_rate_limit
from app.core.scoped_db import scoped_client
from app.schemas.reader_qa import ReaderQaRequest
from app.services.reader_qa_service import (
    build_reader_qa_context,
    stream_reader_question_answer,
)

router = APIRouter(prefix="/api/v1/reader", tags=["Reader QA"])


def _assert_current_doc_exists(client, payload: ReaderQaRequest, device_uuid: str) -> None:
    current_doc_result = (
        client.table("documents")
        .select("id")
        .eq("id", payload.current_doc_id)
        .eq("device_uuid", device_uuid)
        .limit(1)
        .execute()
    )
    if not (current_doc_result.data or []):
        raise HTTPException(status_code=404, detail="Current document not found")


def _sse_event(event: str, payload: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.post("/qa/stream", dependencies=[Depends(enforce_paid_rate_limit)])
async def reader_qa_stream(
    payload: ReaderQaRequest,
    device_uuid: str = Depends(get_device_uuid),
) -> StreamingResponse:
    """Stream reader QA answer as SSE events: meta, delta, done, or error."""
    ensure_uuid(payload.current_doc_id, field="current_doc_id")
    for hit in payload.rag_hits:
        ensure_uuid(hit.doc_id, field="rag_hits[].doc_id")
    # WC-Q5：缺 key 在流式开始前就干净返回 503，而不是流到一半（先发 meta 再在生成器内抛错）。
    if not settings.qwen_api_key:
        raise HTTPException(status_code=503, detail="Reader QA 服务暂不可用，请稍后重试")
    try:
        client = scoped_client(get_supabase_client(), device_uuid)
        _assert_current_doc_exists(client, payload, device_uuid)
        context = build_reader_qa_context(client=client, device_uuid=device_uuid, payload=payload)
    except HTTPException:
        raise
    except Exception as exc:
        raise internal_error(exc, label="Reader QA failed") from exc

    def generate_events() -> Iterator[str]:
        answer_parts: list[str] = []
        source_payload = [source.model_dump() for source in context.sources]
        yield _sse_event(
            "meta",
            {
                "sources": source_payload,
                "used_rag": context.used_rag,
                "degraded_note": context.degraded_note,
            },
        )
        try:
            for delta in stream_reader_question_answer(context):
                answer_parts.append(delta)
                yield _sse_event("delta", {"content": delta})
            yield _sse_event("done", {"answer": "".join(answer_parts)})
        except Exception as exc:
            yield _sse_event("error", sse_error_payload(exc, label="Reader QA stream failed"))

    return StreamingResponse(
        generate_events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
