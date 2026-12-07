"""CLI for Quest 3.1: Jina Reader clean text + Qwen summary."""

from __future__ import annotations

import argparse
import time
from pathlib import Path
import sys

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.services.parser_service import fetch_clean_markdown, summarize_with_qwen


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ReadVerse Quest 3.1 parser")
    parser.add_argument("url", help="Target article URL")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    started_at = time.time()

    print(f"[1/3] 正在抓取并净化网页: {args.url}", flush=True)
    markdown = fetch_clean_markdown(args.url)
    print(f"[1/3] 完成，净化文本长度: {len(markdown)} 字符", flush=True)

    print("[2/3] 正在调用大模型生成摘要...", flush=True)
    summary = summarize_with_qwen(markdown)
    print("[2/3] 完成", flush=True)

    print("[3/3] 输出结果", flush=True)
    print("=== CLEAN MARKDOWN ===")
    print(markdown)
    print("\n=== SUMMARY (<=50字) ===")
    print(summary)
    print(f"\n[Done] 总耗时: {time.time() - started_at:.1f}s", flush=True)


if __name__ == "__main__":
    main()
