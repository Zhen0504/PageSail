"""Unified internal-error handling: log full detail under a trace_id, never leak it.

Raw exceptions (Supabase/PostgREST DB errors, OSS errors, httpx/upstream response
bodies, Python tracebacks) must never reach the client. These helpers log the
full exception with a short ``trace_id`` and return a sanitized payload that
carries only ``{code, trace_id, message}`` so support can still correlate a
report to the server log.
"""

from __future__ import annotations

import logging
import uuid as _uuid

from fastapi import HTTPException

logger = logging.getLogger("readverse.error")

_GENERIC_MESSAGE = "服务暂时出错，请稍后重试"


def new_trace_id() -> str:
    return _uuid.uuid4().hex[:12]


def internal_error(exc: Exception, *, label: str, status_code: int = 500) -> HTTPException:
    """Log ``exc`` (full traceback) under a trace_id; return a sanitized HTTPException.

    Usage: ``raise internal_error(exc, label="Create document failed") from exc``.
    The response body never contains the raw exception.
    """
    trace_id = new_trace_id()
    logger.exception("%s [trace=%s]", label, trace_id)
    return HTTPException(
        status_code=status_code,
        detail={"code": "internal_error", "trace_id": trace_id, "message": _GENERIC_MESSAGE},
    )


def sse_error_payload(exc: Exception, *, label: str) -> dict:
    """Sanitized SSE ``error`` event payload (logs full ``exc`` under a trace_id)."""
    trace_id = new_trace_id()
    logger.exception("%s [trace=%s]", label, trace_id)
    return {"code": "internal_error", "trace_id": trace_id, "message": "回答生成失败，请稍后重试"}
