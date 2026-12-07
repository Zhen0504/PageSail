#!/usr/bin/env python3
"""Print a dry-run plan for final demo samples.

This script is intentionally read-only. It does not write Supabase, Chroma,
OSS, local files, or remote APIs. H-03 can reuse this plan for the real writer.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import json
from pathlib import Path
import sys
from typing import Literal


ROOT_DIR = Path(__file__).resolve().parents[2]
DEFAULT_SAMPLE_LIST = ROOT_DIR / "docs" / "fixtures" / "final-demo-sample-list.md"

Requirement = Literal["required", "optional"]


@dataclass(frozen=True)
class FinalDemoSample:
    sample_id: str
    requirement: Requirement
    kind: str
    title: str
    preparation: str
    capability: str
    expected: str
    needs_network: bool = False
    needs_backend: bool = True
    needs_model_keys: bool = False
    needs_audio_file: bool = False
    writes_remote: bool = False


REQUIRED_SAMPLES: tuple[FinalDemoSample, ...] = (
    FinalDemoSample(
        sample_id="DEMO-TEXT-01",
        requirement="required",
        kind="text",
        title="端侧 AI 隐私与延迟短文",
        preparation="通过文本导入创建",
        capability="Home -> Reader -> Reader QA -> RAG",
        expected="Reader 可读；QA 可回答隐私/延迟问题；RAG 能联想到相关段落",
        needs_model_keys=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-MD-01",
        requirement="required",
        kind="markdown/file",
        title="复杂 Markdown 技术笔记",
        preparation="上传 Markdown 文件，内容含标题、表格、引用、代码、长段",
        capability="Markdown 渲染、分块、RAG EvidenceHit",
        expected="Reader 中结构显示正常；RAG 查询 EvidenceHit@K 或表格字段可命中",
        needs_model_keys=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-VOICE-01",
        requirement="required",
        kind="voice_note",
        title="语音速记样本",
        preparation="上传一段 20-60 秒语音或使用已转写 fixture",
        capability="语音上传、ASR 摘要、voice_note Reader、RAG 入库",
        expected="原音频卡片可见；转写/摘要可见；相关问题可通过 QA 回答",
        needs_model_keys=True,
        needs_audio_file=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-WEB-READY-01",
        requirement="required",
        kind="link",
        title="ready 新闻/博客网页",
        preparation="导入稳定网页或本地 mock ready 网页",
        capability="网页清洗、原文来源卡、Reader、RAG",
        expected="parse_status=ready；Reader 有正文；原文卡片展示域名；RAG 可命中网页要点",
        needs_network=True,
        needs_model_keys=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-WEB-DEGRADED-01",
        requirement="required",
        kind="link",
        title="degraded 保护页/限流页",
        preparation="导入登录页、验证码页、429 页或 mock degraded 网页",
        capability="网页质量治理、degraded 展示、RAG 跳过",
        expected="parse_status=degraded；Home/Reader 有降级说明；不污染正常 RAG",
        needs_network=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-RAG-01",
        requirement="required",
        kind="rag",
        title="Qwen/rerank 技术查询",
        preparation="使用 RAG seed docs 或 Markdown 样本",
        capability="云端 RAG、rerank、trace",
        expected="VITE_SHOW_RAG_TRACE=true 时 trace 可见；候选/返回数量正常",
        needs_model_keys=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-LOCAL-RAG-01",
        requirement="required",
        kind="local_rag",
        title="qwen3-rerank 本地检索",
        preparation="同步本地向量后断网或模拟本地优先",
        capability="本地 BM25/RRF、本地优先先返",
        expected="离线或云端慢时仍展示本地 hits",
        needs_model_keys=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-TTS-01",
        requirement="required",
        kind="tts/podcast",
        title="单篇伴读播客",
        preparation="对 ready 文档触发播客生成",
        capability="TTS、音频播放、音频资源管理",
        expected="播客生成后可播放；资源管理页可看到音频",
        needs_model_keys=True,
    ),
)

OPTIONAL_SAMPLES: tuple[FinalDemoSample, ...] = (
    FinalDemoSample(
        sample_id="DEMO-OFFLINE-01",
        requirement="optional",
        kind="offline",
        title="离线阅读与本地 RAG",
        preparation="先缓存文档和向量，再断网",
        capability="离线阅读、本地 RAG、云端失败保留本地",
        expected="Reader 可打开缓存文档；RAG 不因断网阻断",
    ),
    FinalDemoSample(
        sample_id="DEMO-RESOURCE-01",
        requirement="optional",
        kind="resource",
        title="本机移除与恢复",
        preparation="对已同步文档执行本机移除，再从恢复中心拉回",
        capability="资源治理、vector restore",
        expected="移除后本地空间释放；恢复后文档/向量可用",
    ),
    FinalDemoSample(
        sample_id="DEMO-TRACE-01",
        requirement="optional",
        kind="rag_trace",
        title="Reader RAG Trace",
        preparation="开启 VITE_SHOW_RAG_TRACE=true",
        capability="trace 可观测性",
        expected="面板显示 embedding model、rerank、candidate、returned、latency",
        needs_model_keys=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-QA-01",
        requirement="optional",
        kind="reader_qa",
        title="Reader 流式问答",
        preparation="对当前文提问“这篇文章的核心观点是什么”",
        capability="Reader QA、来源、RAG context",
        expected="回答自然；有 sources；used_rag 与上下文一致",
        needs_model_keys=True,
    ),
    FinalDemoSample(
        sample_id="DEMO-WEB-SOURCE-01",
        requirement="optional",
        kind="source_card",
        title="原文来源核验",
        preparation="使用 ready 网页样本",
        capability="原文卡片、复制/打开链接",
        expected="Reader 标题下方可见来源域名，可打开原文",
        needs_network=True,
    ),
)


def build_plan(*, include_optional: bool) -> tuple[FinalDemoSample, ...]:
    if include_optional:
        return REQUIRED_SAMPLES + OPTIONAL_SAMPLES
    return REQUIRED_SAMPLES


def summarize(samples: tuple[FinalDemoSample, ...]) -> dict[str, int]:
    return {
        "required": sum(1 for sample in samples if sample.requirement == "required"),
        "optional": sum(1 for sample in samples if sample.requirement == "optional"),
        "needs_network": sum(1 for sample in samples if sample.needs_network),
        "needs_backend": sum(1 for sample in samples if sample.needs_backend),
        "needs_model_keys": sum(1 for sample in samples if sample.needs_model_keys),
        "needs_audio_file": sum(1 for sample in samples if sample.needs_audio_file),
        "writes_remote": sum(1 for sample in samples if sample.writes_remote),
    }


def render_text_plan(
    *,
    samples: tuple[FinalDemoSample, ...],
    device_uuid: str,
    sample_list_path: Path,
) -> str:
    summary = summarize(samples)
    lines = [
        f"device_uuid={device_uuid}",
        f"sample_list={sample_list_path}",
        f"samples={summary['required']} required, {summary['optional']} optional",
        f"needs_network={summary['needs_network']}",
        f"needs_backend={summary['needs_backend']}",
        f"needs_model_keys={summary['needs_model_keys']}",
        f"needs_audio_file={summary['needs_audio_file']}",
        f"writes_remote={summary['writes_remote']}",
        "",
    ]
    for sample in samples:
        lines.append(
            "[PLAN] {sample_id} requirement={requirement} kind={kind} title={title}".format(
                sample_id=sample.sample_id,
                requirement=sample.requirement,
                kind=sample.kind,
                title=sample.title,
            )
        )
        lines.append(f"       prepare={sample.preparation}")
        lines.append(f"       capability={sample.capability}")
        lines.append(f"       expected={sample.expected}")
        flags = [
            name
            for name, enabled in (
                ("network", sample.needs_network),
                ("backend", sample.needs_backend),
                ("model_keys", sample.needs_model_keys),
                ("audio_file", sample.needs_audio_file),
            )
            if enabled
        ]
        lines.append(f"       needs={','.join(flags) if flags else 'none'}")
    return "\n".join(lines)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Dry-run final demo sample preparation plan.")
    parser.add_argument("--device-uuid", default="final-demo")
    parser.add_argument("--sample-list", type=Path, default=DEFAULT_SAMPLE_LIST)
    parser.add_argument("--include-optional", action="store_true")
    parser.add_argument("--json", action="store_true", help="Print the dry-run plan as JSON.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv or sys.argv[1:])
    samples = build_plan(include_optional=args.include_optional)
    payload = {
        "device_uuid": args.device_uuid,
        "sample_list": str(args.sample_list),
        "summary": summarize(samples),
        "samples": [asdict(sample) for sample in samples],
    }

    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        print(
            render_text_plan(
                samples=samples,
                device_uuid=args.device_uuid,
                sample_list_path=args.sample_list,
            )
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
