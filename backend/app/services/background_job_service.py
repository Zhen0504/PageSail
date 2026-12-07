"""Best-effort persistence for ReadVerse background job state."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import logging
from typing import Any


BACKGROUND_JOBS_TABLE = "background_jobs"

logger = logging.getLogger(__name__)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(metadata, dict):
        return {}
    safe: dict[str, Any] = {}
    for key, value in metadata.items():
        if isinstance(key, str) and value is not None:
            safe[key] = value
    return safe


def _with_filters(query, *, device_uuid: str, job_id: str | None, job_type: str | None, resource_id: str | None):
    if job_id:
        return query.eq("id", job_id).eq("device_uuid", device_uuid)
    query = query.eq("device_uuid", device_uuid)
    if job_type:
        query = query.eq("job_type", job_type)
    if resource_id:
        query = query.eq("resource_id", resource_id)
    return query


def create_background_job(
    *,
    client,
    device_uuid: str,
    job_type: str,
    resource_id: str,
    metadata: dict[str, Any] | None = None,
) -> str | None:
    """Create a background job row.

    The feature is intentionally best effort: migration lag must not break the
    user-facing action that already has its own domain row.
    """
    now = _now_iso()
    try:
        result = (
            client.table(BACKGROUND_JOBS_TABLE)
            .insert(
                {
                    "device_uuid": device_uuid,
                    "job_type": job_type,
                    "resource_id": resource_id,
                    "status": "pending",
                    "metadata": _safe_metadata(metadata),
                    "error_code": None,
                    "error_message": None,
                    "created_at": now,
                    "updated_at": now,
                }
            )
            .execute()
        )
        rows = result.data or []
        return str(rows[0].get("id")) if rows and rows[0].get("id") else None
    except Exception as exc:
        logger.warning(
            "Background job create skipped: job_type=%s resource_id=%s error=%s",
            job_type,
            resource_id,
            exc,
        )
        return None


def get_latest_background_job(
    *,
    client,
    device_uuid: str,
    job_type: str,
    resource_id: str,
) -> dict[str, Any] | None:
    try:
        result = (
            client.table(BACKGROUND_JOBS_TABLE)
            .select("*")
            .eq("device_uuid", device_uuid)
            .eq("job_type", job_type)
            .eq("resource_id", resource_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        rows = result.data or []
        return dict(rows[0]) if rows else None
    except Exception as exc:
        logger.warning(
            "Background job lookup skipped: job_type=%s resource_id=%s error=%s",
            job_type,
            resource_id,
            exc,
        )
        return None


def _merge_replay_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    merged = _safe_metadata(metadata)
    replay_count = merged.get("replay_count")
    try:
        merged["replay_count"] = int(replay_count) + 1
    except (TypeError, ValueError):
        merged["replay_count"] = 1
    merged["replayed_at"] = _now_iso()
    return merged


def claim_stale_background_jobs_for_replay(
    *,
    client,
    device_uuid: str,
    job_type: str,
    stale_minutes: int,
    limit: int = 5,
) -> list[dict[str, Any]]:
    """Claim stale pending/processing jobs so callers can safely replay them.

    This is a lightweight lock: rows are selected by old ``updated_at`` then
    updated with a fresh heartbeat before the caller dispatches work. A second
    process using the same cutoff will no longer match the claimed rows.
    """
    now = _now_iso()
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=stale_minutes)).isoformat()
    try:
        result = (
            client.table(BACKGROUND_JOBS_TABLE)
            .select("*")
            .eq("device_uuid", device_uuid)
            .eq("job_type", job_type)
            .in_("status", ["pending", "processing"])
            .lt("updated_at", cutoff)
            .order("updated_at", desc=False)
            .limit(max(1, min(limit, 50)))
            .execute()
        )
        claimed: list[dict[str, Any]] = []
        for row in result.data or []:
            job_id = str(row.get("id") or "").strip()
            if not job_id:
                continue
            metadata = _merge_replay_metadata(row.get("metadata") if isinstance(row.get("metadata"), dict) else {})
            update_result = (
                client.table(BACKGROUND_JOBS_TABLE)
                .update(
                    {
                        "status": "processing",
                        "metadata": metadata,
                        "updated_at": now,
                        "started_at": now,
                        "heartbeat_at": now,
                    }
                )
                .eq("id", job_id)
                .eq("device_uuid", device_uuid)
                .eq("job_type", job_type)
                .in_("status", ["pending", "processing"])
                .lt("updated_at", cutoff)
                .execute()
            )
            claimed.extend(dict(item) for item in (update_result.data or []))
        return claimed
    except Exception as exc:
        logger.warning("Background job replay claim skipped: job_type=%s error=%s", job_type, exc)
        return []


def mark_background_job_processing(
    *,
    client,
    device_uuid: str,
    job_id: str | None = None,
    job_type: str | None = None,
    resource_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    if not job_id:
        return
    now = _now_iso()
    payload: dict[str, Any] = {
        "status": "processing",
        "updated_at": now,
        "started_at": now,
        "heartbeat_at": now,
    }
    if metadata:
        payload["metadata"] = _safe_metadata(metadata)
    try:
        _with_filters(
            client.table(BACKGROUND_JOBS_TABLE).update(payload),
            device_uuid=device_uuid,
            job_id=job_id,
            job_type=job_type,
            resource_id=resource_id,
        ).execute()
    except Exception as exc:
        logger.warning("Background job processing update skipped: resource_id=%s error=%s", resource_id or job_id, exc)


def mark_background_job_ready(
    *,
    client,
    device_uuid: str,
    job_id: str | None = None,
    job_type: str | None = None,
    resource_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    if not job_id:
        return
    now = _now_iso()
    payload: dict[str, Any] = {
        "status": "ready",
        "error_code": None,
        "error_message": None,
        "updated_at": now,
        "completed_at": now,
        "heartbeat_at": now,
    }
    if metadata:
        payload["metadata"] = _safe_metadata(metadata)
    try:
        _with_filters(
            client.table(BACKGROUND_JOBS_TABLE).update(payload),
            device_uuid=device_uuid,
            job_id=job_id,
            job_type=job_type,
            resource_id=resource_id,
        ).execute()
    except Exception as exc:
        logger.warning("Background job ready update skipped: resource_id=%s error=%s", resource_id or job_id, exc)


def mark_background_job_failed(
    *,
    client,
    device_uuid: str,
    job_id: str | None = None,
    job_type: str | None = None,
    resource_id: str | None = None,
    error_code: str | None = None,
    error_message: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    if not job_id:
        return
    now = _now_iso()
    payload: dict[str, Any] = {
        "status": "failed",
        "error_code": error_code,
        "error_message": (error_message or "")[:500] or None,
        "updated_at": now,
        "completed_at": now,
        "heartbeat_at": now,
    }
    if metadata:
        payload["metadata"] = _safe_metadata(metadata)
    try:
        _with_filters(
            client.table(BACKGROUND_JOBS_TABLE).update(payload),
            device_uuid=device_uuid,
            job_id=job_id,
            job_type=job_type,
            resource_id=resource_id,
        ).execute()
    except Exception as exc:
        logger.warning("Background job failed update skipped: resource_id=%s error=%s", resource_id or job_id, exc)


def mark_stale_background_jobs_failed(
    *,
    client,
    device_uuid: str,
    job_type: str,
    stale_minutes: int,
    error_code: str,
    error_message: str,
) -> None:
    now = _now_iso()
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=stale_minutes)).isoformat()
    try:
        (
            client.table(BACKGROUND_JOBS_TABLE)
            .update(
                {
                    "status": "failed",
                    "error_code": error_code,
                    "error_message": error_message,
                    "updated_at": now,
                    "completed_at": now,
                }
            )
            .eq("device_uuid", device_uuid)
            .eq("job_type", job_type)
            .in_("status", ["pending", "processing"])
            .lt("updated_at", cutoff)
            .execute()
        )
    except Exception as exc:
        logger.warning("Background stale job reap skipped: job_type=%s error=%s", job_type, exc)
