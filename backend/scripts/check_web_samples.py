"""Check imported web sample quality expectations without live network access."""

from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import sys
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.web_content_cleaner_service import clean_web_markdown
from app.services.web_quality_service import inspect_web_markdown


DEFAULT_FIXTURE = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "web_samples.json"


def _load_samples(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as file:
        payload = json.load(file)
    if not isinstance(payload, list):
        raise ValueError("web samples fixture must be a JSON array")
    return [sample for sample in payload if isinstance(sample, dict)]


def check_samples(samples: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], Counter[str]]:
    rows: list[dict[str, Any]] = []
    counts: Counter[str] = Counter()
    for index, sample in enumerate(samples, 1):
        markdown = str(sample.get("sample_markdown") or "").strip()
        url = str(sample.get("url") or "").strip()
        clean_result = clean_web_markdown(markdown)
        inspected_markdown = clean_result.clean_markdown or markdown
        quality = inspect_web_markdown(inspected_markdown, url)
        expected_status = str(sample.get("expected_status") or "").strip()
        expected_reason_code = sample.get("expected_reason_code")
        status_ok = quality.status == expected_status
        reason_ok = not expected_reason_code or quality.reason_code == expected_reason_code
        ok = status_ok and reason_ok
        counts[quality.status] += 1
        counts["passed" if ok else "failed"] += 1
        rows.append(
            {
                "index": index,
                "id": sample.get("id"),
                "site": sample.get("site"),
                "url": url,
                "expected_status": expected_status,
                "actual_status": quality.status,
                "expected_reason_code": expected_reason_code,
                "actual_reason_code": quality.reason_code,
                "text_length": quality.text_length,
                "boilerplate_score": round(quality.boilerplate_score, 2),
                "duplicate_line_ratio": round(quality.duplicate_line_ratio, 2),
                "ok": ok,
            }
        )
    counts["total"] = len(rows)
    return rows, counts


def _print_markdown(rows: list[dict[str, Any]], counts: Counter[str]) -> None:
    print(
        "SUMMARY "
        f"total={counts['total']} ready={counts['ready']} degraded={counts['degraded']} "
        f"passed={counts['passed']} failed={counts['failed']}"
    )
    print("|#|样本|站点|期望|实际|原因码|长度|样板分|重复率|结果|")
    print("|-:|---|---|---|---|---|---:|---:|---:|---|")
    for row in rows:
        reason = row["actual_reason_code"] or ""
        result = "PASS" if row["ok"] else "FAIL"
        print(
            f"|{row['index']}|{row['id']}|{row['site']}|{row['expected_status']}|"
            f"{row['actual_status']}|{reason}|{row['text_length']}|"
            f"{row['boilerplate_score']:.2f}|{row['duplicate_line_ratio']:.2f}|{result}|"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description="Check web ready/degraded sample expectations.")
    parser.add_argument("--fixture", type=Path, default=DEFAULT_FIXTURE)
    parser.add_argument("--json", action="store_true", help="Print machine-readable JSON results.")
    parser.add_argument("--allow-mismatch", action="store_true", help="Exit 0 even when samples mismatch.")
    args = parser.parse_args()

    rows, counts = check_samples(_load_samples(args.fixture))
    if args.json:
        print(json.dumps({"summary": dict(counts), "rows": rows}, ensure_ascii=False, indent=2))
    else:
        _print_markdown(rows, counts)
    return 0 if args.allow_mismatch or counts["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
