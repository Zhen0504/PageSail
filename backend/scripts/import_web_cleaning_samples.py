"""Import representative web cleaning samples through the app API path."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.db import get_supabase_client
from scripts.safety import validate_destructive_confirmation
from main import app


DEFAULT_DEVICE_UUID = "web-cleaning-samples"

SAMPLES: list[tuple[str, str, str]] = [
    ("微信公众号直链", "mp.weixin.qq.com", "https://mp.weixin.qq.com/s/8JqgJXFjqmSNJH0cQKHkhg"),
    (
        "微信公众号代理/限流",
        "readgzh",
        "https://api.readgzh.site/rd?url=https://mp.weixin.qq.com/s/8JqgJXFjqmSNJH0cQKHkhg",
    ),
    ("新闻门户", "新浪新闻", "https://news.sina.com.cn/c/2026-05-28/doc-inhzmtwq0171809.shtml"),
    ("新闻门户", "澎湃新闻", "https://www.thepaper.cn/newsDetail_forward_33140408"),
    ("政府网站", "中国政府网", "https://www.gov.cn/yaowen/liebiao/202506/content_7026606.htm"),
    (
        "通讯社",
        "新华网",
        "https://www.news.cn/politics/leaders/20260519/aef1eae31c2d4df2b37a810727022951/c.html",
    ),
    ("新闻门户", "中新网", "https://www.chinanews.com.cn/cj/2026/04-16/10604812.shtml"),
    ("商业媒体", "虎嗅", "https://www.huxiu.com/article/4829032.html"),
    ("创投媒体", "36氪", "https://www.36kr.com/p/3647421911601029"),
    ("技术媒体", "InfoQ", "https://www.infoq.cn/article/2B1adWKlxpisOtxhOSfj"),
    ("开发社区", "掘金", "https://juejin.cn/post/7626192281234309147"),
    ("技术博客平台", "CSDN", "https://blog.csdn.net/fengdu78/article/details/126132662"),
    ("技术博客平台", "博客园", "https://www.cnblogs.com/chuqianyu/p/14259043.html"),
    ("个人博客", "阮一峰博客", "https://www.ruanyifeng.com/blog/2024/05/weekly-issue-302.html"),
    ("开发者社区", "火山引擎开发者", "https://developer.volcengine.com/articles/7387289389165969447"),
    ("社区日报", "elasticsearch.cn", "https://elasticsearch.cn/article/15308"),
    ("知识社区", "智源社区", "https://hub.baai.ac.cn/view/52649"),
    ("百科", "中文维基", "https://zh.wikipedia.org/wiki/%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD"),
    ("百科", "百度百科", "https://baike.baidu.com/item/%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD/9180"),
    ("论文摘要", "arXiv", "https://arxiv.org/abs/1706.03762"),
    ("官方文档", "Python Docs", "https://docs.python.org/zh-cn/3/tutorial/index.html"),
    ("官方文档", "MDN", "https://developer.mozilla.org/zh-CN/docs/Web/JavaScript"),
    ("官方文档", "React Docs", "https://react.dev/learn"),
    ("官方文档", "Vite Docs", "https://vite.dev/guide/"),
    ("组件文档", "Ant Design", "https://ant.design/docs/react/introduce-cn"),
    (
        "英文科技媒体",
        "TechCrunch",
        "https://techcrunch.com/2026/05/14/what-happens-when-ai-starts-building-itself/",
    ),
    (
        "英文科技媒体",
        "TechCrunch2",
        "https://techcrunch.com/2026/05/27/triomics-nabs-22m-to-bring-oncology-specific-ai-to-cancer-centers/",
    ),
    ("创新媒体", "极客公园", "https://www.geekpark.net/news/357802"),
    (
        "问答社区",
        "StackOverflow",
        "https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array",
    ),
    ("书影音社区", "豆瓣书评", "https://book.douban.com/review/14816469/"),
]


def _source_url_candidates(url: str) -> list[str]:
    return [url, url + "/"] if not url.endswith("/") else [url, url.rstrip("/")]


def _clear_selected_documents(device_uuid: str) -> int:
    client = get_supabase_client()
    old_ids: list[str] = []
    for _, _, url in SAMPLES:
        rows = (
            client.table("documents")
            .select("id,source_url,title")
            .eq("device_uuid", device_uuid)
            .in_("source_url", _source_url_candidates(url))
            .execute()
            .data
            or []
        )
        old_ids.extend(row["id"] for row in rows)

    if old_ids:
        client.table("document_podcasts").delete().in_("doc_id", old_ids).execute()
        client.table("documents").delete().in_("id", old_ids).execute()
    return len(old_ids)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import representative web cleaning samples.")
    parser.add_argument("--device-uuid", default=DEFAULT_DEVICE_UUID)
    parser.add_argument("--execute", action="store_true", help="Write remote sample documents.")
    parser.add_argument(
        "--confirm-device-uuid",
        default="",
        help="Must exactly match --device-uuid when --execute is used.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    device_uuid = args.device_uuid.strip()
    print(f"[PLAN] selected={len(SAMPLES)} device_uuid={device_uuid}")
    if not args.execute:
        print("[DRY_RUN] pass --execute with --confirm-device-uuid to import and clean old samples")
        return 0
    try:
        validate_destructive_confirmation(
            device_uuid=device_uuid,
            confirm_device_uuid=args.confirm_device_uuid,
            operation="import_web_cleaning_samples --execute",
        )
    except ValueError as exc:
        print(f"[ERROR] {exc}")
        return 2

    db = get_supabase_client()
    api = TestClient(app)
    print(f"[CLEAN_OLD] documents={_clear_selected_documents(device_uuid)}")

    results: list[tuple] = []
    for idx, (kind, site, url) in enumerate(SAMPLES, 1):
        try:
            response = api.post(
                "/api/v1/documents/import-link",
                json={"url": url},
                headers={"X-Device-UUID": device_uuid},
            )
            if response.status_code >= 400:
                message = response.text[:160].replace("\n", " ")
                results.append((idx, kind, site, f"HTTP_{response.status_code}", "", "", "", 0, message))
                print(f"[{idx:02d}] FAIL {site} HTTP {response.status_code} {message}")
                continue

            payload = response.json()
            doc_id = payload.get("doc_id")
            status = payload.get("status")
            q_status = payload.get("quality_status")
            q_reason = payload.get("quality_reason_code") or ""
            row = (
                db.table("documents")
                .select("title,parse_status,raw_content,source_url")
                .eq("id", doc_id)
                .single()
                .execute()
                .data
                or {}
            )
            title = (row.get("title") or "")[:70].replace("\n", " ")
            content_len = len(row.get("raw_content") or "")
            results.append((idx, kind, site, status, q_status, q_reason, doc_id, content_len, title))
            print(
                f"[{idx:02d}] OK {kind}/{site} doc_id={doc_id} "
                f"status={status} quality={q_status}/{q_reason} chars={content_len} title={title}"
            )
        except Exception as exc:
            message = f"{type(exc).__name__}: {str(exc)[:160]}".replace("\n", " ")
            results.append((idx, kind, site, "EXC", type(exc).__name__, "", "", 0, message))
            print(f"[{idx:02d}] EXC {site} {message}")

    ready = sum(1 for row in results if row[3] == "ready")
    degraded = sum(1 for row in results if row[3] == "degraded")
    failed = len(results) - ready - degraded
    print("SUMMARY")
    print(f"total={len(results)} ready={ready} degraded={degraded} failed={failed}")
    print("|#|类型|站点|状态|质量原因|doc_id|chars|标题|")
    print("|-:|---|---|---|---|---|---:|---|")
    for idx, kind, site, status, q_status, q_reason, doc_id, content_len, title in results:
        print(f"|{idx}|{kind}|{site}|{status}|{q_status}/{q_reason}|{doc_id}|{content_len}|{title}|")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
