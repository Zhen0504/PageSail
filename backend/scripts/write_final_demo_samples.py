#!/usr/bin/env python3
"""Prepare final demo samples through the backend API.

Default mode is dry-run. Pass --execute to create documents through the local
backend API. The script never talks to Supabase/Chroma/OSS directly.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import json
from pathlib import Path
import sys
from typing import Any, Literal
from urllib.parse import urlparse

import httpx


ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT_DIR / "backend"
SCRIPTS_DIR = BACKEND_DIR / "scripts"
DEFAULT_API_BASE_URL = "http://127.0.0.1:8000"
DEFAULT_READY_URL = "https://www.ruanyifeng.com/blog/2024/05/weekly-issue-302.html"
DEFAULT_DEGRADED_URL = "https://example.com/login"

if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from plan_final_demo_samples import FinalDemoSample, build_plan, summarize  # noqa: E402


ActionStatus = Literal["planned", "written", "skipped", "failed"]


DEMO_TEXT_BODY = """云端模型适合复杂推理，但会带来网络延迟。

端侧模型可以在离线状态下提供摘要、搜索和问答。隐私敏感内容优先在本地处理。

本地优先 RAG 可以先返回设备上的相关片段，再等待云端增强。如果云端超时，Reader 应保留本地结果，不应该清空用户已经看到的联想内容。
"""


DEMO_MARKDOWN_BODY = """## RAG Trace

| 指标 | 说明 |
| --- | --- |
| Recall@K | 返回结果是否包含目标文档 |
| EvidenceHit@K | 返回内容是否包含证据关键词 |
| latency_ms | inline RAG 请求耗时 |

> degraded 网页不应进入向量库，避免验证码、登录页和限流页污染正常检索。

```ts
retrieveLocalRagHits("qwen3-rerank 重排怎么做", { topK: 3 });
```

本地优先 RAG 的目标不是替代云端质量链路，而是让用户先看到本地可用结果。Reader 停留在段落后会先尝试本地向量仓，如果命中，就立即展示本地 hits；随后云端 inline RAG 返回时，再用云端 hits 增强或替换。本地没有命中时，Reader 继续等待云端。云端失败或者超时时，如果本地已有结果，则保留本地结果，不展示阻断式错误。这个策略能覆盖断网、云端慢、云端失败和快速滚动旧请求迟到等演示场景。
"""


@dataclass(frozen=True)
class DemoWriteAction:
    sample_id: str
    kind: str
    operation: str
    status: ActionStatus
    detail: str
    doc_id: str | None = None
    task_id: str | None = None


@dataclass
class DemoWriteSummary:
    documents_created: int = 0
    upload_tasks_created: int = 0
    links_imported: int = 0
    voice_notes_created: int = 0
    podcasts_requested: int = 0
    skipped: int = 0
    failed: int = 0
    writes_remote: int = 0


def should_trust_env_proxy(api_base_url: str) -> bool:
    host = (urlparse(api_base_url).hostname or "").strip().lower()
    return host not in {"127.0.0.1", "localhost", "::1"}


def sample_operation(sample: FinalDemoSample) -> str:
    if sample.sample_id == "DEMO-TEXT-01":
        return "create_text_document"
    if sample.sample_id == "DEMO-MD-01":
        return "upload_markdown_file"
    if sample.sample_id == "DEMO-WEB-READY-01":
        return "import_ready_link"
    if sample.sample_id == "DEMO-WEB-DEGRADED-01":
        return "import_degraded_link"
    if sample.sample_id == "DEMO-VOICE-01":
        return "upload_voice_note"
    if sample.sample_id == "DEMO-TTS-01":
        return "generate_document_podcast"
    return "manual_or_existing_sample"


def create_text_document(client: httpx.Client, api_base_url: str, device_uuid: str) -> str:
    response = client.post(
        f"{api_base_url}/api/v1/documents/",
        headers={"Content-Type": "application/json", "X-Device-UUID": device_uuid},
        json={"title": "端侧 AI 隐私与延迟短文", "raw_content": DEMO_TEXT_BODY},
    )
    response.raise_for_status()
    return str(response.json()["doc_id"])


def upload_markdown_file(client: httpx.Client, api_base_url: str, device_uuid: str) -> tuple[str, str]:
    markdown_text = "# ReadVerse RAG 评测与分块说明\n\n" + DEMO_MARKDOWN_BODY
    response = client.post(
        f"{api_base_url}/api/v1/documents/upload",
        headers={"X-Device-UUID": device_uuid},
        files={"file": ("readverse-rag-demo.md", markdown_text.encode("utf-8"), "text/markdown")},
    )
    response.raise_for_status()
    payload = response.json()
    return str(payload["doc_id"]), str(payload["task_id"])


def import_link_document(client: httpx.Client, api_base_url: str, device_uuid: str, url: str) -> str:
    response = client.post(
        f"{api_base_url}/api/v1/documents/import-link",
        headers={"Content-Type": "application/json", "X-Device-UUID": device_uuid},
        json={"url": url},
    )
    response.raise_for_status()
    return str(response.json()["doc_id"])


def upload_voice_note(
    client: httpx.Client,
    api_base_url: str,
    device_uuid: str,
    voice_file: Path,
    duration_sec: int,
) -> str:
    response = client.post(
        f"{api_base_url}/api/v1/documents/voice-notes/upload",
        headers={"X-Device-UUID": device_uuid},
        data={"duration_sec": str(duration_sec), "note": "复赛演示语音速记样本"},
        files={"file": (voice_file.name, voice_file.read_bytes(), "audio/mpeg")},
    )
    response.raise_for_status()
    return str(response.json()["doc_id"])


def generate_podcast(client: httpx.Client, api_base_url: str, device_uuid: str, doc_id: str) -> str:
    response = client.post(
        f"{api_base_url}/api/v1/documents/{doc_id}/podcast/generate",
        headers={"Content-Type": "application/json", "X-Device-UUID": device_uuid},
        json={},
    )
    response.raise_for_status()
    return str(response.json()["id"])


def plan_action(sample: FinalDemoSample, *, voice_file: Path | None, generate_tts: bool) -> DemoWriteAction:
    operation = sample_operation(sample)
    if operation == "upload_voice_note" and voice_file is None:
        return DemoWriteAction(
            sample_id=sample.sample_id,
            kind=sample.kind,
            operation=operation,
            status="skipped",
            detail="需要 --voice-file 才能真实上传语音样本",
        )
    if operation == "generate_document_podcast" and not generate_tts:
        return DemoWriteAction(
            sample_id=sample.sample_id,
            kind=sample.kind,
            operation=operation,
            status="skipped",
            detail="需要 --generate-tts 才会触发单篇播客生成",
        )
    if operation == "manual_or_existing_sample":
        return DemoWriteAction(
            sample_id=sample.sample_id,
            kind=sample.kind,
            operation=operation,
            status="skipped",
            detail="该样本依赖前置文档、vector sync 或人工演示，不由 H-03 直接写入",
        )
    return DemoWriteAction(
        sample_id=sample.sample_id,
        kind=sample.kind,
        operation=operation,
        status="planned",
        detail="ready to execute",
    )


def update_summary(summary: DemoWriteSummary, action: DemoWriteAction) -> None:
    if action.status == "skipped":
        summary.skipped += 1
        return
    if action.status == "failed":
        summary.failed += 1
        return
    if action.status != "written":
        return
    summary.writes_remote += 1
    if action.operation == "create_text_document":
        summary.documents_created += 1
    elif action.operation == "upload_markdown_file":
        summary.upload_tasks_created += 1
    elif action.operation in {"import_ready_link", "import_degraded_link"}:
        summary.links_imported += 1
    elif action.operation == "upload_voice_note":
        summary.voice_notes_created += 1
    elif action.operation == "generate_document_podcast":
        summary.podcasts_requested += 1


def execute_sample(
    *,
    sample: FinalDemoSample,
    client: httpx.Client,
    api_base_url: str,
    device_uuid: str,
    ready_url: str,
    degraded_url: str,
    voice_file: Path | None,
    voice_duration_sec: int,
    generated_doc_ids: dict[str, str],
    generate_tts: bool,
) -> DemoWriteAction:
    planned = plan_action(sample, voice_file=voice_file, generate_tts=generate_tts)
    if planned.status == "skipped":
        return planned
    try:
        if planned.operation == "create_text_document":
            doc_id = create_text_document(client, api_base_url, device_uuid)
            generated_doc_ids[sample.sample_id] = doc_id
            return DemoWriteAction(sample.sample_id, sample.kind, planned.operation, "written", "created", doc_id)
        if planned.operation == "upload_markdown_file":
            doc_id, task_id = upload_markdown_file(client, api_base_url, device_uuid)
            generated_doc_ids[sample.sample_id] = doc_id
            return DemoWriteAction(
                sample.sample_id,
                sample.kind,
                planned.operation,
                "written",
                "upload task created",
                doc_id,
                task_id,
            )
        if planned.operation == "import_ready_link":
            doc_id = import_link_document(client, api_base_url, device_uuid, ready_url)
            generated_doc_ids[sample.sample_id] = doc_id
            return DemoWriteAction(sample.sample_id, sample.kind, planned.operation, "written", ready_url, doc_id)
        if planned.operation == "import_degraded_link":
            doc_id = import_link_document(client, api_base_url, device_uuid, degraded_url)
            generated_doc_ids[sample.sample_id] = doc_id
            return DemoWriteAction(sample.sample_id, sample.kind, planned.operation, "written", degraded_url, doc_id)
        if planned.operation == "upload_voice_note" and voice_file is not None:
            doc_id = upload_voice_note(client, api_base_url, device_uuid, voice_file, voice_duration_sec)
            generated_doc_ids[sample.sample_id] = doc_id
            return DemoWriteAction(sample.sample_id, sample.kind, planned.operation, "written", voice_file.name, doc_id)
        if planned.operation == "generate_document_podcast":
            doc_id = generated_doc_ids.get("DEMO-TEXT-01")
            if not doc_id:
                return DemoWriteAction(
                    sample.sample_id,
                    sample.kind,
                    planned.operation,
                    "skipped",
                    "需要 DEMO-TEXT-01 成功写入后才能生成播客",
                )
            podcast_id = generate_podcast(client, api_base_url, device_uuid, doc_id)
            return DemoWriteAction(sample.sample_id, sample.kind, planned.operation, "written", podcast_id, doc_id)
    except Exception as exc:  # pragma: no cover - exercised by real API failures
        return DemoWriteAction(sample.sample_id, sample.kind, planned.operation, "failed", str(exc)[:300])
    return planned


def render_actions(
    *,
    actions: list[DemoWriteAction],
    summary: DemoWriteSummary,
    device_uuid: str,
    execute: bool,
) -> str:
    mode = "EXECUTE" if execute else "DRY-RUN"
    lines = [
        f"mode={mode}",
        f"device_uuid={device_uuid}",
        (
            "documents_created={documents_created} upload_tasks_created={upload_tasks_created} "
            "links_imported={links_imported} voice_notes_created={voice_notes_created} "
            "podcasts_requested={podcasts_requested} skipped={skipped} failed={failed} "
            "writes_remote={writes_remote}"
        ).format(**summary.__dict__),
        "",
    ]
    for action in actions:
        lines.append(
            "[{mode}] {sample_id} operation={operation} status={status} detail={detail}".format(
                mode=mode,
                sample_id=action.sample_id,
                operation=action.operation,
                status=action.status,
                detail=action.detail,
            )
        )
        if action.doc_id:
            lines.append(f"        doc_id={action.doc_id}")
        if action.task_id:
            lines.append(f"        task_id={action.task_id}")
    return "\n".join(lines)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Create final demo samples through the backend API.")
    parser.add_argument("--device-uuid", default="final-demo")
    parser.add_argument("--api-base-url", default=DEFAULT_API_BASE_URL)
    parser.add_argument("--execute", action="store_true", help="Actually call backend APIs.")
    parser.add_argument("--include-optional", action="store_true")
    parser.add_argument("--ready-url", default=DEFAULT_READY_URL)
    parser.add_argument("--degraded-url", default=DEFAULT_DEGRADED_URL)
    parser.add_argument("--voice-file", type=Path)
    parser.add_argument("--voice-duration-sec", type=int, default=30)
    parser.add_argument("--generate-tts", action="store_true")
    parser.add_argument("--json", action="store_true")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv or sys.argv[1:])
    samples = build_plan(include_optional=args.include_optional)
    api_base_url = args.api_base_url.rstrip("/")
    actions: list[DemoWriteAction] = []
    summary = DemoWriteSummary()
    generated_doc_ids: dict[str, str] = {}

    if not args.execute:
        for sample in samples:
            action = plan_action(sample, voice_file=args.voice_file, generate_tts=args.generate_tts)
            actions.append(action)
            update_summary(summary, action)
    else:
        trust_env = should_trust_env_proxy(api_base_url)
        with httpx.Client(timeout=60.0, trust_env=trust_env) as client:
            for sample in samples:
                action = execute_sample(
                    sample=sample,
                    client=client,
                    api_base_url=api_base_url,
                    device_uuid=args.device_uuid,
                    ready_url=args.ready_url,
                    degraded_url=args.degraded_url,
                    voice_file=args.voice_file,
                    voice_duration_sec=args.voice_duration_sec,
                    generated_doc_ids=generated_doc_ids,
                    generate_tts=args.generate_tts,
                )
                actions.append(action)
                update_summary(summary, action)

    payload: dict[str, Any] = {
        "mode": "execute" if args.execute else "dry-run",
        "device_uuid": args.device_uuid,
        "summary": asdict(summary),
        "plan_summary": summarize(samples),
        "actions": [asdict(action) for action in actions],
    }
    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        print(render_actions(actions=actions, summary=summary, device_uuid=args.device_uuid, execute=args.execute))
    return 1 if summary.failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
