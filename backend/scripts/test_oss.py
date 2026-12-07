"""Quest 1.2 OSS connectivity test script."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sys

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.utils.oss_client import upload_file


def main() -> None:
    now = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    local_path = Path("/tmp/readverse-oss-test.txt")
    local_path.write_text(f"readverse oss test at {now}\n", encoding="utf-8")

    object_key = f"test/readverse-oss-{now}.txt"
    url = upload_file(local_path, object_key)

    print("[OK] Upload succeeded")
    print(f"[URL] {url}")


if __name__ == "__main__":
    main()
