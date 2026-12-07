"""CLI for Quest 8.2 MinerU image asset upload verification."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys
import time

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.services.mineru_image_service import upload_image_assets_to_oss
from app.services.mineru_parser_service import MinerUParseError


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ReadVerse Quest 8.2 MinerU image upload")
    parser.add_argument("source", help="Local file path or public URL to upload image assets from")
    parser.add_argument(
        "--data-id",
        default="",
        help="Optional MinerU data_id for tracing this upload job",
    )
    parser.add_argument(
        "--max-preview",
        type=int,
        default=8,
        help="How many uploaded image assets to print in preview",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    started_at = time.time()
    print(f"[1/3] 正在准备上传 MinerU 图片资源: {args.source}", flush=True)

    result = upload_image_assets_to_oss(args.source, data_id=args.data_id or None)

    print("[2/3] 图片资源上传完成", flush=True)
    print(
        f"[INFO] mode={result.mode} data_id={result.data_id} uploaded_count={len(result.uploaded_assets)}",
        flush=True,
    )
    print(f"[INFO] full_zip_url={result.full_zip_url}", flush=True)

    max_preview = max(1, args.max_preview)
    print("[3/3] 上传结果预览", flush=True)
    for asset in result.uploaded_assets[:max_preview]:
        print(
            f"[IMAGE] index={asset.index} page_index={asset.page_index} "
            f"path={asset.relative_path} url={asset.public_url} caption={asset.caption or '-'}",
            flush=True,
        )
    if len(result.uploaded_assets) > max_preview:
        print(f"...[truncated] total={len(result.uploaded_assets)}", flush=True)

    print(f"\n[Done] 总耗时: {time.time() - started_at:.1f}s", flush=True)


if __name__ == "__main__":
    try:
        main()
    except MinerUParseError as exc:
        print(f"[ERROR] MinerU image upload failed: {exc}", flush=True)
        raise SystemExit(1) from exc
    except Exception as exc:  # pragma: no cover - CLI guard
        print(f"[ERROR] Unexpected failure: {exc}", flush=True)
        raise SystemExit(1) from exc
