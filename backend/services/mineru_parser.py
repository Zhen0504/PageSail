"""CLI for Quest 7.1 MinerU precise parse verification."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys
import time

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.services.mineru_parser_service import MinerUParseError, parse_document


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ReadVerse Quest 7.1 MinerU parser")
    parser.add_argument("source", help="Local file path or public URL to parse")
    parser.add_argument(
        "--data-id",
        default="",
        help="Optional MinerU data_id for tracing this parse job",
    )
    parser.add_argument(
        "--preview-chars",
        type=int,
        default=1600,
        help="Max chars to print from parsed Markdown preview",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    started_at = time.time()
    print(f"[1/3] 正在提交 MinerU 精准解析任务: {args.source}", flush=True)

    result = parse_document(args.source, data_id=args.data_id or None)

    print("[2/3] 解析完成", flush=True)
    print(
        f"[INFO] mode={result.mode} state={result.state} "
        f"task_id={result.task_id or '-'} batch_id={result.batch_id or '-'} "
        f"data_id={result.data_id}",
        flush=True,
    )
    if result.trace_id:
        print(f"[INFO] trace_id={result.trace_id}", flush=True)
    if result.full_zip_url:
        print(f"[INFO] full_zip_url={result.full_zip_url}", flush=True)

    preview_chars = max(1, args.preview_chars)
    markdown_preview = result.markdown[:preview_chars]
    print("[3/3] Markdown 输出预览", flush=True)
    print("=== MARKDOWN BEGIN ===")
    print(markdown_preview)
    if len(result.markdown) > preview_chars:
        print("\n...[truncated]...")
    print("=== MARKDOWN END ===")
    print(f"\n[Done] 总耗时: {time.time() - started_at:.1f}s", flush=True)


if __name__ == "__main__":
    try:
        main()
    except MinerUParseError as exc:
        print(f"[ERROR] MinerU parse failed: {exc}", flush=True)
        raise SystemExit(1) from exc
    except Exception as exc:  # pragma: no cover - CLI guard
        print(f"[ERROR] Unexpected failure: {exc}", flush=True)
        raise SystemExit(1) from exc
