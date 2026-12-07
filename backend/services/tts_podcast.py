"""CLI for Quest 3.3: synthesize a fixed podcast snippet and upload to OSS."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.services.tts_service import synthesize_podcast_to_oss


DEFAULT_SCRIPT = (
    "主持人A：欢迎来到知境ReadVerse。"
    "主持人B：今天我们用三分钟回顾一篇技术文章的核心观点。"
    "主持人A：你将听到要点、应用场景和下一步行动建议。"
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ReadVerse Quest 3.3 TTS podcast test")
    parser.add_argument("--device-uuid", required=True, help="Anonymous device UUID")
    parser.add_argument("--script", default=DEFAULT_SCRIPT, help="Podcast script text")
    parser.add_argument("--vcn", default="", help="Optional voice id (vcn)")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    print("[1/2] 正在生成播客音频并上传 OSS...")
    url = synthesize_podcast_to_oss(
        script_text=args.script,
        device_uuid=args.device_uuid,
        vcn=args.vcn or None,
    )
    print("[2/2] 完成")
    print(f"[URL] {url}")


if __name__ == "__main__":
    main()
