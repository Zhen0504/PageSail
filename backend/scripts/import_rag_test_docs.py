#!/usr/bin/env python3
"""Cross-platform importer for rag_test_docs."""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

import httpx

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT_DIR / "backend"
DOC_DIR = ROOT_DIR / "rag_test_docs"
DEFAULT_API_BASE_URL = "http://127.0.0.1:8000"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _env_flag(name: str, default: bool = False) -> bool:
    value = os.getenv(name, "")
    if not value:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Import markdown files from rag_test_docs into documents table and ChromaDB",
    )
    parser.add_argument(
        "--device-uuid",
        default=os.getenv("DEVICE_UUID", "").strip(),
        help="Anonymous device UUID. Defaults to DEVICE_UUID env var.",
    )
    parser.add_argument(
        "--api-base-url",
        default=os.getenv("API_BASE_URL", DEFAULT_API_BASE_URL).strip(),
        help=f"Backend API base URL. Defaults to {DEFAULT_API_BASE_URL}.",
    )
    parser.add_argument(
        "--only-prefix",
        default=os.getenv("ONLY_PREFIX", "").strip(),
        help="Only import files matching '<prefix>_*.md'. Example: 06",
    )
    parser.add_argument(
        "--skip-existing-title",
        action="store_true",
        default=_env_flag("SKIP_EXISTING_TITLE", False),
        help="Skip docs whose title already exists under the same device.",
    )
    return parser.parse_args()


def extract_title_and_body(markdown_text: str, fallback_title: str) -> tuple[str, str]:
    lines = markdown_text.splitlines()
    if not lines:
        return fallback_title, ""

    first_line = lines[0].strip()
    title = re.sub(r"^#\s*", "", first_line).strip() or fallback_title
    raw_content = "\n".join(lines[1:]).strip() if len(lines) > 1 else ""
    return title, raw_content


def fetch_existing_titles(client: httpx.Client, api_base_url: str, device_uuid: str) -> set[str]:
    response = client.get(
        f"{api_base_url}/api/v1/documents/",
        headers={"X-Device-UUID": device_uuid},
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, list):
        raise RuntimeError(f"Unexpected documents response: {payload}")
    titles: set[str] = set()
    for item in payload:
        if isinstance(item, dict):
            title = str(item.get("title", "")).strip()
            if title:
                titles.add(title)
    return titles


def create_document(
    client: httpx.Client,
    api_base_url: str,
    device_uuid: str,
    title: str,
    raw_content: str,
) -> str:
    response = client.post(
        f"{api_base_url}/api/v1/documents/",
        headers={
            "Content-Type": "application/json",
            "X-Device-UUID": device_uuid,
        },
        json={
            "title": title,
            "raw_content": raw_content,
        },
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict) or not payload.get("doc_id"):
        raise RuntimeError(f"documents upload failed: {payload}")
    return str(payload["doc_id"])


def should_trust_env_proxy(api_base_url: str) -> bool:
    host = (urlparse(api_base_url).hostname or "").strip().lower()
    return host not in {"127.0.0.1", "localhost", "::1"}


def ensure_api_reachable(api_base_url: str, trust_env_proxy: bool) -> None:
    health_url = f"{api_base_url}/health"
    try:
        with httpx.Client(timeout=5.0, trust_env=trust_env_proxy) as client:
            response = client.get(health_url)
            response.raise_for_status()
    except httpx.HTTPError as exc:
        raise RuntimeError(
            "Backend API is unreachable. "
            f"Checked: {health_url}. "
            "Please start backend first, e.g.: "
            "uvicorn main:app --host 127.0.0.1 --port 8000 --reload"
        ) from exc


def import_docs(args: argparse.Namespace) -> int:
    from app.services.vectorizer_service import chunk_and_store

    device_uuid = args.device_uuid.strip()
    if not device_uuid:
        print("[ERROR] DEVICE_UUID is required.")
        print(
            "[USAGE] python backend/scripts/import_rag_test_docs.py "
            "--device-uuid <your-device-uuid> [--only-prefix 06] [--skip-existing-title]",
        )
        return 1

    if not DOC_DIR.is_dir():
        print(f"[ERROR] rag_test_docs directory not found: {DOC_DIR}")
        return 1

    api_base_url = args.api_base_url.rstrip("/")
    files = sorted(DOC_DIR.glob("*.md"))
    if args.only_prefix:
        files = [path for path in files if path.name.startswith(f"{args.only_prefix}_")]

    if not files:
        print("[WARN] No markdown files matched the current filter.")
        return 0

    print(f"[INFO] Importing docs from: {DOC_DIR}")
    print(f"[INFO] API base: {api_base_url}")
    print(f"[INFO] DEVICE_UUID: {device_uuid}")
    if args.only_prefix:
        print(f"[INFO] ONLY_PREFIX: {args.only_prefix}")
    if args.skip_existing_title:
        print("[INFO] SKIP_EXISTING_TITLE: true")

    existing_titles: set[str] = set()
    trust_env_proxy = should_trust_env_proxy(api_base_url)
    if not trust_env_proxy:
        print("[INFO] Local API detected, bypassing HTTP_PROXY/HTTPS_PROXY for this import.")

    ensure_api_reachable(api_base_url, trust_env_proxy)

    with httpx.Client(timeout=60.0, trust_env=trust_env_proxy) as client:
        if args.skip_existing_title:
            existing_titles = fetch_existing_titles(client, api_base_url, device_uuid)

        for file_path in files:
            markdown_text = file_path.read_text(encoding="utf-8")
            fallback_title = file_path.stem
            title, raw_content = extract_title_and_body(markdown_text, fallback_title)

            if args.skip_existing_title and title in existing_titles:
                print(f"[DOC] Skip existing title: {title}")
                continue

            print(f"[DOC] Uploading: {title}")
            doc_id = create_document(
                client=client,
                api_base_url=api_base_url,
                device_uuid=device_uuid,
                title=title,
                raw_content=raw_content,
            )
            print(f"[DOC] OK doc_id={doc_id}")

            result = chunk_and_store(
                markdown_text=markdown_text,
                device_uuid=device_uuid,
                doc_id=doc_id,
                source_url=f"local://rag_test_docs/{file_path.name}",
            )
            print(
                "[VEC] OK "
                f"doc_id={result['doc_id']} "
                f"chunk_count={result['chunk_count']} "
                f"collection_count={result['collection_count']}",
            )

            if args.skip_existing_title:
                existing_titles.add(title)

    print("[DONE] RAG test docs imported and vectorized.")
    return 0


def main() -> None:
    args = parse_args()
    try:
        raise SystemExit(import_docs(args))
    except httpx.HTTPStatusError as exc:
        response_text = exc.response.text.strip()
        print(
            "[ERROR] API request failed: "
            f"status={exc.response.status_code}, body={response_text or '<empty>'}",
        )
        raise SystemExit(1) from exc
    except httpx.ConnectError as exc:
        print(
            "[ERROR] Backend connection failed. "
            "Please start API first: "
            "uvicorn main:app --host 127.0.0.1 --port 8000 --reload",
        )
        raise SystemExit(1) from exc
    except Exception as exc:
        print(f"[ERROR] Import failed: {exc}")
        raise SystemExit(1) from exc


if __name__ == "__main__":
    main()
