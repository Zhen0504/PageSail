#!/usr/bin/env python3
"""Dry-run-first repair for obviously dirty imported web titles."""

from __future__ import annotations

import argparse
from pathlib import Path
import re
import sys

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.db import get_supabase_client
from app.services.web_content_cleaner_service import normalize_web_document_title


DIRTY_TITLE_RE = re.compile(
    r"!\[|\[\s*\]\(|javascript:void\(0\)|跳至主要内容|skip\s+to\s+main\s+content|"
    r"^(?:关闭|close|logo|image\s*\d*|图片\s*\d*)$|https?://.{80,}",
    re.IGNORECASE,
)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--device-uuid", required=True, help="Only inspect this device's rows")
    parser.add_argument("--apply", action="store_true", help="Apply updates; default is dry-run")
    parser.add_argument(
        "--confirm-device-uuid",
        help="Required with --apply and must exactly match --device-uuid",
    )
    args = parser.parse_args()
    if args.apply and args.confirm_device_uuid != args.device_uuid:
        parser.error("--apply requires matching --confirm-device-uuid")

    client = get_supabase_client()
    response = (
        client.table("documents")
        .select("id,title,source_url,document_type")
        .eq("device_uuid", args.device_uuid)
        .eq("document_type", "link")
        .execute()
    )
    rows = response.data or []
    changes: list[tuple[str, str, str]] = []
    for row in rows:
        old_title = str(row.get("title") or "")
        source_url = str(row.get("source_url") or "")
        if not source_url or not DIRTY_TITLE_RE.search(old_title):
            continue
        new_title = normalize_web_document_title(old_title, source_url)
        if new_title and new_title != old_title:
            changes.append((str(row["id"]), old_title, new_title))

    mode = "APPLY" if args.apply else "DRY-RUN"
    print(f"[{mode}] device={args.device_uuid} candidates={len(changes)}")
    for doc_id, old_title, new_title in changes:
        print(f"{doc_id}: {old_title!r} -> {new_title!r}")
        if args.apply:
            (
                client.table("documents")
                .update({"title": new_title})
                .eq("id", doc_id)
                .eq("device_uuid", args.device_uuid)
                .execute()
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
