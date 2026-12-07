"""Safety helpers for scripts that can write or delete project data."""

from __future__ import annotations


def validate_destructive_confirmation(
    *,
    device_uuid: str,
    confirm_device_uuid: str | None,
    operation: str,
) -> None:
    """Require an exact device UUID confirmation before destructive script work."""
    expected = str(device_uuid or "").strip()
    actual = str(confirm_device_uuid or "").strip()
    if not expected:
        raise ValueError(f"{operation} requires a non-empty --device-uuid")
    if not actual:
        raise ValueError(f"{operation} requires --confirm-device-uuid {expected}")
    if actual != expected:
        raise ValueError(
            f"{operation} confirmation mismatch: --confirm-device-uuid must equal --device-uuid ({expected})"
        )
