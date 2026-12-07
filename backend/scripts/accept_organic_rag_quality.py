"""Import real web pages and evaluate organic RAG quality.

The script intentionally goes through the normal /import-link and /rag/inline
API paths so the resulting report is not based on fixture seed documents.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import statistics
import sys
import time
from typing import Any

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.db import get_supabase_client
from scripts.safety import validate_destructive_confirmation
from app.utils.chroma_client import get_or_create_collection
from main import app


BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_ROOT.parent
DEFAULT_DEVICE_UUID = "wangshanchong-organic-rag"
DEFAULT_REPORT_PATH = REPO_ROOT / "docs" / "qa" / "organic-rag-quality-acceptance.md"
DEFAULT_JSON_PATH = BACKEND_ROOT / "reports" / "organic_rag_quality_acceptance.json"
DEFAULT_LOCAL_CASES_PATH = BACKEND_ROOT / "reports" / "organic_rag_local_cases.json"
PROXY_ENV_KEYS = (
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
)


@dataclass(frozen=True)
class OrganicQuestion:
    id: str
    query: str
    evidence_keywords: tuple[str, ...]
    rationale: str


@dataclass(frozen=True)
class OrganicSource:
    id: str
    kind: str
    site: str
    url: str
    question: OrganicQuestion


@dataclass(frozen=True)
class NegativeQuestion:
    id: str
    query: str
    max_returned_count: int
    rationale: str


ORGANIC_SOURCES: tuple[OrganicSource, ...] = (
    OrganicSource(
        id="python-tutorial",
        kind="官方文档",
        site="Python Docs",
        url="https://docs.python.org/zh-cn/3/tutorial/index.html",
        question=OrganicQuestion(
            id="organic-python-tutorial",
            query="Python 教程中如何从解释器或脚本开始运行程序？",
            evidence_keywords=("解释器", "interpreter", "Python"),
            rationale="用自然问题询问 Python 官方教程的入门运行方式。",
        ),
    ),
    OrganicSource(
        id="python-stdtypes",
        kind="官方文档",
        site="Python Stdtypes",
        url="https://docs.python.org/zh-cn/3/library/stdtypes.html",
        question=OrganicQuestion(
            id="organic-python-stdtypes",
            query="Python 文档怎样说明列表、元组、字典这些内置类型？",
            evidence_keywords=("列表", "元组", "dictionary", "dict"),
            rationale="覆盖 Python 标准类型页的核心概念。",
        ),
    ),
    OrganicSource(
        id="mdn-javascript",
        kind="官方文档",
        site="MDN JavaScript",
        url="https://developer.mozilla.org/zh-CN/docs/Web/JavaScript",
        question=OrganicQuestion(
            id="organic-mdn-javascript",
            query="MDN 如何解释 JavaScript 在网页开发中的作用？",
            evidence_keywords=("JavaScript", "脚本", "Web"),
            rationale="以中文自然问法覆盖 MDN JavaScript 总览。",
        ),
    ),
    OrganicSource(
        id="mdn-fetch",
        kind="官方文档",
        site="MDN Fetch API",
        url="https://developer.mozilla.org/zh-CN/docs/Web/API/Fetch_API",
        question=OrganicQuestion(
            id="organic-mdn-fetch",
            query="Fetch API 用来发起网络请求时主要解决什么问题？",
            evidence_keywords=("Fetch", "Request", "Response", "网络"),
            rationale="覆盖 Fetch API 的请求/响应语义。",
        ),
    ),
    OrganicSource(
        id="react-learn",
        kind="官方文档",
        site="React Docs",
        url="https://react.dev/learn",
        question=OrganicQuestion(
            id="organic-react-learn",
            query="React 学习文档如何描述组件和 JSX 的关系？",
            evidence_keywords=("component", "JSX", "组件"),
            rationale="询问 React Learn 总览中的组件与 JSX。",
        ),
    ),
    OrganicSource(
        id="react-state",
        kind="官方文档",
        site="React State",
        url="https://react.dev/learn/state-a-components-memory",
        question=OrganicQuestion(
            id="organic-react-state",
            query="React 为什么把 state 称为组件的记忆？",
            evidence_keywords=("state", "memory", "组件"),
            rationale="覆盖 React state 页面标题概念。",
        ),
    ),
    OrganicSource(
        id="vite-guide",
        kind="官方文档",
        site="Vite Guide",
        url="https://vite.dev/guide/",
        question=OrganicQuestion(
            id="organic-vite-guide",
            query="Vite 指南中如何创建并启动一个新项目？",
            evidence_keywords=("npm create", "vite", "dev"),
            rationale="询问 Vite 官方入门命令。",
        ),
    ),
    OrganicSource(
        id="typescript-everyday-types",
        kind="官方文档",
        site="TypeScript Handbook",
        url="https://www.typescriptlang.org/docs/handbook/2/everyday-types.html",
        question=OrganicQuestion(
            id="organic-typescript-types",
            query="TypeScript 手册如何解释常见基础类型和类型注解？",
            evidence_keywords=("string", "number", "boolean", "type"),
            rationale="覆盖 TypeScript everyday types 的基础类型。",
        ),
    ),
    OrganicSource(
        id="fastapi-first-steps",
        kind="官方文档",
        site="FastAPI",
        url="https://fastapi.tiangolo.com/tutorial/first-steps/",
        question=OrganicQuestion(
            id="organic-fastapi-first-steps",
            query="FastAPI 第一个示例如何声明路径操作并返回数据？",
            evidence_keywords=("FastAPI", "path operation", "@app.get", "return"),
            rationale="询问 FastAPI first steps 的最小示例。",
        ),
    ),
    OrganicSource(
        id="nodejs-introduction",
        kind="官方文档",
        site="Node.js Learn",
        url="https://nodejs.org/en/learn/getting-started/introduction-to-nodejs",
        question=OrganicQuestion(
            id="organic-nodejs-intro",
            query="Node.js 介绍中怎样说明它运行 JavaScript 的方式？",
            evidence_keywords=("Node.js", "JavaScript", "runtime", "V8"),
            rationale="覆盖 Node.js 入门介绍。",
        ),
    ),
    OrganicSource(
        id="git-branching",
        kind="官方文档",
        site="Pro Git",
        url="https://git-scm.com/book/en/v2/Git-Branching-Branches-in-a-Nutshell",
        question=OrganicQuestion(
            id="organic-git-branching",
            query="Pro Git 中分支为什么只是指向提交的轻量指针？",
            evidence_keywords=("branch", "pointer", "commit"),
            rationale="覆盖 Git 分支内部模型。",
        ),
    ),
    OrganicSource(
        id="docker-get-started",
        kind="官方文档",
        site="Docker Docs",
        url="https://docs.docker.com/get-started/",
        question=OrganicQuestion(
            id="organic-docker-started",
            query="Docker 入门文档如何解释容器和镜像的作用？",
            evidence_keywords=("container", "image", "Docker"),
            rationale="覆盖 Docker get started 的核心对象。",
        ),
    ),
    OrganicSource(
        id="postgresql-intro",
        kind="官方文档",
        site="PostgreSQL Docs",
        url="https://www.postgresql.org/docs/current/intro-whatis.html",
        question=OrganicQuestion(
            id="organic-postgresql-intro",
            query="PostgreSQL 文档如何说明它作为对象关系数据库的特点？",
            evidence_keywords=("PostgreSQL", "object-relational", "database"),
            rationale="覆盖 PostgreSQL what is 页面。",
        ),
    ),
    OrganicSource(
        id="sqlite-about",
        kind="官方文档",
        site="SQLite",
        url="https://www.sqlite.org/about.html",
        question=OrganicQuestion(
            id="organic-sqlite-about",
            query="SQLite 官方介绍为什么说它是自包含、无服务器的数据库引擎？",
            evidence_keywords=("self-contained", "serverless", "SQLite"),
            rationale="覆盖 SQLite about 页的核心特性。",
        ),
    ),
    OrganicSource(
        id="kubernetes-overview",
        kind="官方文档",
        site="Kubernetes Docs",
        url="https://kubernetes.io/docs/concepts/overview/",
        question=OrganicQuestion(
            id="organic-kubernetes-overview",
            query="Kubernetes 概览如何描述容器编排和自动化部署？",
            evidence_keywords=("Kubernetes", "container", "orchestration", "deployment"),
            rationale="覆盖 Kubernetes 概览中的平台定位。",
        ),
    ),
    OrganicSource(
        id="arxiv-transformer",
        kind="论文摘要",
        site="arXiv",
        url="https://arxiv.org/abs/1706.03762",
        question=OrganicQuestion(
            id="organic-arxiv-transformer",
            query="Transformer 论文为什么强调只依赖注意力机制而不是循环或卷积？",
            evidence_keywords=("attention", "recurrent", "convolution", "Transformer"),
            rationale="覆盖 Attention Is All You Need 摘要。",
        ),
    ),
    OrganicSource(
        id="wikipedia-ai",
        kind="百科",
        site="Wikipedia AI",
        url="https://zh.wikipedia.org/wiki/%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD",
        question=OrganicQuestion(
            id="organic-wikipedia-ai",
            query="维基百科怎样概括人工智能研究机器智能的目标？",
            evidence_keywords=("人工智能", "机器", "智能"),
            rationale="覆盖中文维基人工智能条目。",
        ),
    ),
    OrganicSource(
        id="wikipedia-rag",
        kind="百科",
        site="Wikipedia RAG",
        url="https://en.wikipedia.org/wiki/Retrieval-augmented_generation",
        question=OrganicQuestion(
            id="organic-wikipedia-rag",
            query="检索增强生成为什么要把信息检索结果交给生成模型？",
            evidence_keywords=("retrieval", "generation", "language model", "RAG"),
            rationale="覆盖 RAG 百科条目的基本定义。",
        ),
    ),
    OrganicSource(
        id="supabase-functions",
        kind="官方文档",
        site="Supabase Docs",
        url="https://supabase.com/docs/guides/functions",
        question=OrganicQuestion(
            id="organic-supabase-functions",
            query="Supabase Edge Functions 适合处理哪些服务端逻辑？",
            evidence_keywords=("Edge Functions", "Deno", "server-side", "Supabase"),
            rationale="覆盖 Supabase functions 文档定位。",
        ),
    ),
    OrganicSource(
        id="tailwind-vite",
        kind="官方文档",
        site="Tailwind CSS",
        url="https://tailwindcss.com/docs/installation/using-vite",
        question=OrganicQuestion(
            id="organic-tailwind-vite",
            query="Tailwind 使用 Vite 安装时需要配置哪些插件或 CSS 导入？",
            evidence_keywords=("Vite", "Tailwind", "@tailwindcss/vite", "CSS"),
            rationale="覆盖 Tailwind Vite 安装步骤。",
        ),
    ),
    OrganicSource(
        id="pydantic-models",
        kind="官方文档",
        site="Pydantic Docs",
        url="https://docs.pydantic.dev/latest/concepts/models/",
        question=OrganicQuestion(
            id="organic-pydantic-models",
            query="Pydantic 文档如何说明模型用于校验和管理结构化数据？",
            evidence_keywords=("Pydantic", "model", "validation", "data"),
            rationale="覆盖 Pydantic models 概念页。",
        ),
    ),
    OrganicSource(
        id="flask-quickstart",
        kind="官方文档",
        site="Flask Docs",
        url="https://flask.palletsprojects.com/en/stable/quickstart/",
        question=OrganicQuestion(
            id="organic-flask-quickstart",
            query="Flask 快速开始如何创建第一个应用和路由？",
            evidence_keywords=("Flask", "route", "app", "Hello"),
            rationale="覆盖 Flask quickstart 的最小应用示例。",
        ),
    ),
    OrganicSource(
        id="django-overview",
        kind="官方文档",
        site="Django Docs",
        url="https://docs.djangoproject.com/en/stable/intro/overview/",
        question=OrganicQuestion(
            id="organic-django-overview",
            query="Django 概览怎样描述它对快速 Web 开发的帮助？",
            evidence_keywords=("Django", "web", "development", "framework"),
            rationale="覆盖 Django overview 的框架定位。",
        ),
    ),
    OrganicSource(
        id="rust-book",
        kind="官方文档",
        site="Rust Book",
        url="https://doc.rust-lang.org/book/",
        question=OrganicQuestion(
            id="organic-rust-book",
            query="Rust 官方书如何介绍所有权和安全性这些语言目标？",
            evidence_keywords=("Rust", "ownership", "safety", "book"),
            rationale="覆盖 The Rust Programming Language 首页。",
        ),
    ),
    OrganicSource(
        id="go-getting-started",
        kind="官方文档",
        site="Go Docs",
        url="https://go.dev/doc/tutorial/getting-started",
        question=OrganicQuestion(
            id="organic-go-getting-started",
            query="Go 入门教程如何创建模块并运行 hello world 程序？",
            evidence_keywords=("go mod init", "Hello", "module", "go run"),
            rationale="覆盖 Go getting started 教程。",
        ),
    ),
)


NEGATIVE_QUESTIONS: tuple[NegativeQuestion, ...] = (
    NegativeQuestion(
        id="organic-negative-cooking",
        query="奶油蘑菇汤在烤箱里应该烤多久，黄油和淡奶油比例是多少？",
        max_returned_count=0,
        rationale="技术文档语料中不应强行返回烹饪配方证据。",
    ),
    NegativeQuestion(
        id="organic-negative-travel",
        query="京都赏樱三日游怎么安排温泉酒店和夜间摄影路线？",
        max_returned_count=0,
        rationale="公开技术/百科/论文语料中不应强行返回旅行攻略证据。",
    ),
)


def _preview(value: str, limit: int = 180) -> str:
    normalized = " ".join(value.split())
    return normalized[:limit] + ("..." if len(normalized) > limit else "")


def _disable_env_proxy() -> dict[str, str]:
    removed: dict[str, str] = {}
    for key in PROXY_ENV_KEYS:
        if key in os.environ:
            removed[key] = os.environ.pop(key)
    return removed


def _restore_env_proxy(snapshot: dict[str, str]) -> None:
    for key, value in snapshot.items():
        os.environ[key] = value


def _md_cell(value: Any, limit: int = 180) -> str:
    return _preview(str(value), limit).replace("|", "\\|")


def _normalize_text(value: str) -> str:
    return value.casefold()


def _source_url_candidates(url: str) -> list[str]:
    return [url, url + "/"] if not url.endswith("/") else [url, url.rstrip("/")]


def _clear_device_data(device_uuid: str) -> dict[str, int]:
    db = get_supabase_client()
    rows = (
        db.table("documents")
        .select("id")
        .eq("device_uuid", device_uuid)
        .execute()
        .data
        or []
    )
    doc_ids = [str(row.get("id")) for row in rows if row.get("id")]
    if doc_ids:
        db.table("document_podcasts").delete().eq("device_uuid", device_uuid).execute()
        db.table("mind_sync_archives").delete().eq("device_uuid", device_uuid).execute()
        db.table("documents").delete().eq("device_uuid", device_uuid).execute()

    removed_vectors = 0
    collection = get_or_create_collection()
    try:
        vector_rows = collection.get(where={"device_uuid": device_uuid}, include=[])
        vector_ids = vector_rows.get("ids") or []
        removed_vectors = len(vector_ids)
        if vector_ids:
            collection.delete(ids=vector_ids)
    except Exception:
        removed_vectors = 0

    return {"documents": len(doc_ids), "vectors": removed_vectors}


def _find_document_by_url(device_uuid: str, url: str) -> dict[str, Any] | None:
    db = get_supabase_client()
    rows = (
        db.table("documents")
        .select("id,title,parse_status,raw_content,source_url,document_type")
        .eq("device_uuid", device_uuid)
        .in_("source_url", _source_url_candidates(url))
        .limit(1)
        .execute()
        .data
        or []
    )
    return rows[0] if rows else None


def _fetch_document(doc_id: str) -> dict[str, Any]:
    db = get_supabase_client()
    return (
        db.table("documents")
        .select("id,title,parse_status,raw_content,source_url,document_type")
        .eq("id", doc_id)
        .single()
        .execute()
        .data
        or {}
    )


def _count_vectors(doc_id: str, device_uuid: str) -> int:
    collection = get_or_create_collection()
    result = collection.get(where={"doc_id": doc_id}, include=["metadatas"])
    metas = result.get("metadatas") or []
    return sum(
        1
        for metadata in metas
        if isinstance(metadata, dict) and str(metadata.get("device_uuid", "")) == device_uuid
    )


def _import_sources(
    *,
    api: TestClient,
    device_uuid: str,
    sources: tuple[OrganicSource, ...],
    limit: int | None,
) -> list[dict[str, Any]]:
    selected = sources[:limit] if limit else sources
    results: list[dict[str, Any]] = []
    for index, source in enumerate(selected, 1):
        started_at = time.perf_counter()
        print(f"[IMPORT {index:02d}/{len(selected):02d}] {source.site} {source.url}", flush=True)
        try:
            response = api.post(
                "/api/v1/documents/import-link",
                json={"url": source.url},
                headers={"X-Device-UUID": device_uuid},
            )
            elapsed_ms = round((time.perf_counter() - started_at) * 1000)
            if response.status_code >= 400:
                message = _preview(response.text, 240)
                results.append(
                    {
                        "source": source,
                        "ok": False,
                        "status": f"HTTP_{response.status_code}",
                        "error": message,
                        "elapsed_ms": elapsed_ms,
                    }
                )
                print(f"[IMPORT {index:02d}] FAIL HTTP {response.status_code} {message}", flush=True)
                continue

            payload = response.json()
            doc_id = str(payload.get("doc_id", "")).strip()
            row = _fetch_document(doc_id) if doc_id else (_find_document_by_url(device_uuid, source.url) or {})
            vector_count = _count_vectors(doc_id, device_uuid) if doc_id else 0
            raw_content = str(row.get("raw_content") or "")
            result = {
                "source": source,
                "ok": True,
                "doc_id": doc_id,
                "title": str(row.get("title") or ""),
                "status": str(payload.get("status") or row.get("parse_status") or ""),
                "quality_status": str(payload.get("quality_status") or ""),
                "quality_reason_code": str(payload.get("quality_reason_code") or ""),
                "rag_status": str(payload.get("rag_status") or ""),
                "vector_chunk_count": int(payload.get("vector_chunk_count") or vector_count or 0),
                "stored_vector_count": vector_count,
                "content_chars": len(raw_content),
                "source_url": str(row.get("source_url") or payload.get("source_url") or source.url),
                "elapsed_ms": elapsed_ms,
            }
            results.append(result)
            print(
                "[IMPORT %02d] %s doc_id=%s status=%s rag=%s chunks=%s title=%s"
                % (
                    index,
                    "OK" if result["status"] == "ready" else "DEGRADED",
                    doc_id,
                    result["status"],
                    result["rag_status"],
                    result["stored_vector_count"],
                    _preview(result["title"], 72),
                ),
                flush=True,
            )
        except Exception as exc:
            elapsed_ms = round((time.perf_counter() - started_at) * 1000)
            message = f"{type(exc).__name__}: {str(exc)}"
            results.append(
                {
                    "source": source,
                    "ok": False,
                    "status": "EXC",
                    "error": _preview(message, 240),
                    "elapsed_ms": elapsed_ms,
                }
            )
            print(f"[IMPORT {index:02d}] EXC {message}", flush=True)
    return results


def _ready_imports(import_results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        item
        for item in import_results
        if item.get("ok")
        and item.get("doc_id")
        and item.get("status") == "ready"
        and int(item.get("stored_vector_count") or 0) > 0
    ]


def _build_positive_cases(ready_imports: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cases: list[dict[str, Any]] = []
    for item in ready_imports:
        source: OrganicSource = item["source"]
        question = source.question
        cases.append(
            {
                "id": question.id,
                "query": question.query,
                "source_type": source.kind,
                "difficulty": "organic",
                "top_k": 3,
                "expected_doc_ids": [item["doc_id"]],
                "expected_title": item["title"],
                "evidence_keywords": list(question.evidence_keywords),
                "notes": question.rationale,
                "source_url": source.url,
                "site": source.site,
            }
        )
    return cases


def _build_local_cases(ready_imports: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "corpusLabel": "真实有机语料（公开网页正常导入）",
        "notes": [
            "语料均通过 /api/v1/documents/import-link 导入并写入 documents + Chroma。",
            "不包含 local://rag_test_docs、rag_eval seed 或脚本内联构造正文。",
            "问题为导入后独立抽检问题；primary gold 绑定真实 documents.title，再由前端评测解析为 doc_id。",
        ],
        "cases": [
            {
                "id": item["source"].question.id,
                "query": item["source"].question.query,
                "expectedTitle": item["title"],
                "expectedDocId": item["doc_id"],
                "relatedTitles": [],
                "rationale": item["source"].question.rationale,
            }
            for item in ready_imports
        ],
    }


def _call_inline(api: TestClient, *, device_uuid: str, query: str, top_k: int = 3) -> dict[str, Any]:
    response = api.post(
        "/api/v1/rag/inline",
        json={"current_text": query, "top_k": top_k},
        headers={"X-Device-UUID": device_uuid},
    )
    response.raise_for_status()
    return response.json()


def _evaluate_cloud_cases(
    *,
    api: TestClient,
    device_uuid: str,
    positive_cases: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for index, case in enumerate(positive_cases, 1):
        print(f"[CLOUD {index:02d}/{len(positive_cases):02d}] {case['id']}", flush=True)
        started_at = time.perf_counter()
        try:
            payload = _call_inline(api, device_uuid=device_uuid, query=case["query"], top_k=case["top_k"])
            elapsed_ms = round((time.perf_counter() - started_at) * 1000)
            hits = [hit for hit in payload.get("hits", []) if isinstance(hit, dict)]
            returned_doc_ids = [str(hit.get("doc_id", "")) for hit in hits]
            expected_doc_ids = {str(doc_id) for doc_id in case["expected_doc_ids"]}
            combined = _normalize_text("\n".join(str(hit.get("content", "")) for hit in hits))
            matched_keywords = [
                keyword
                for keyword in case["evidence_keywords"]
                if _normalize_text(str(keyword)) in combined
            ]
            trace = payload.get("trace") if isinstance(payload.get("trace"), dict) else {}
            results.append(
                {
                    "id": case["id"],
                    "query": case["query"],
                    "expected_doc_ids": case["expected_doc_ids"],
                    "expected_title": case["expected_title"],
                    "returned_doc_ids": returned_doc_ids,
                    "returned_chunk_ids": [str(hit.get("chunk_id", "")) for hit in hits],
                    "returned_previews": [_preview(str(hit.get("content", ""))) for hit in hits],
                    "top_doc_id": returned_doc_ids[0] if returned_doc_ids else None,
                    "top_title": None,
                    "returned_count": len(hits),
                    "recall_at_3": bool(expected_doc_ids.intersection(returned_doc_ids)),
                    "evidence_hit": bool(matched_keywords),
                    "matched_keywords": matched_keywords,
                    "trace": trace,
                    "latency_ms": int(trace.get("latency_ms") or elapsed_ms),
                    "ok": True,
                    "error": None,
                }
            )
        except Exception as exc:
            results.append(
                {
                    "id": case["id"],
                    "query": case["query"],
                    "expected_doc_ids": case["expected_doc_ids"],
                    "expected_title": case["expected_title"],
                    "returned_doc_ids": [],
                    "returned_chunk_ids": [],
                    "returned_previews": [],
                    "top_doc_id": None,
                    "top_title": None,
                    "returned_count": 0,
                    "recall_at_3": False,
                    "evidence_hit": False,
                    "matched_keywords": [],
                    "trace": None,
                    "latency_ms": None,
                    "ok": False,
                    "error": f"{type(exc).__name__}: {str(exc)}",
                }
            )
            print(f"[CLOUD {index:02d}] EXC {type(exc).__name__}: {exc}", flush=True)
    return results


def _evaluate_negative_cases(*, api: TestClient, device_uuid: str) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for index, case in enumerate(NEGATIVE_QUESTIONS, 1):
        print(f"[NEGATIVE {index:02d}/{len(NEGATIVE_QUESTIONS):02d}] {case.id}", flush=True)
        started_at = time.perf_counter()
        try:
            payload = _call_inline(api, device_uuid=device_uuid, query=case.query, top_k=3)
            elapsed_ms = round((time.perf_counter() - started_at) * 1000)
            hits = [hit for hit in payload.get("hits", []) if isinstance(hit, dict)]
            trace = payload.get("trace") if isinstance(payload.get("trace"), dict) else {}
            returned_count = len(hits)
            results.append(
                {
                    "id": case.id,
                    "query": case.query,
                    "max_returned_count": case.max_returned_count,
                    "returned_count": returned_count,
                    "passed": returned_count <= case.max_returned_count,
                    "returned_doc_ids": [str(hit.get("doc_id", "")) for hit in hits],
                    "returned_previews": [_preview(str(hit.get("content", ""))) for hit in hits],
                    "trace": trace,
                    "latency_ms": int(trace.get("latency_ms") or elapsed_ms),
                    "rationale": case.rationale,
                    "ok": True,
                    "error": None,
                }
            )
        except Exception as exc:
            results.append(
                {
                    "id": case.id,
                    "query": case.query,
                    "max_returned_count": case.max_returned_count,
                    "returned_count": 0,
                    "passed": False,
                    "returned_doc_ids": [],
                    "returned_previews": [],
                    "trace": None,
                    "latency_ms": None,
                    "rationale": case.rationale,
                    "ok": False,
                    "error": f"{type(exc).__name__}: {str(exc)}",
                }
            )
    return results


def _attach_top_titles(results: list[dict[str, Any]], title_by_doc_id: dict[str, str]) -> None:
    for result in results:
        top_doc_id = result.get("top_doc_id")
        if top_doc_id:
            result["top_title"] = title_by_doc_id.get(str(top_doc_id), str(top_doc_id))


def _ratio(numerator: int, denominator: int) -> float:
    if denominator <= 0:
        return 0.0
    return numerator / denominator


def _compute_metrics(
    *,
    attempted_sources: int,
    ready_imports: list[dict[str, Any]],
    cloud_results: list[dict[str, Any]],
    negative_results: list[dict[str, Any]],
    min_ready_docs: int,
    min_positive_cases: int,
) -> dict[str, Any]:
    completed = [item for item in cloud_results if item.get("ok")]
    recall_hits = sum(1 for item in completed if item.get("recall_at_3"))
    evidence_hits = sum(1 for item in completed if item.get("evidence_hit"))
    negative_pass = sum(1 for item in negative_results if item.get("passed"))
    latencies = [int(item["latency_ms"]) for item in completed if item.get("latency_ms") is not None]
    ready_count = len(ready_imports)
    positive_count = len(cloud_results)
    verdict = (
        attempted_sources >= 20
        and ready_count >= min_ready_docs
        and positive_count >= min_positive_cases
        and len(completed) == positive_count
        and _ratio(recall_hits, len(completed)) >= 0.75
        and _ratio(evidence_hits, len(completed)) >= 0.60
        and negative_pass == len(negative_results)
    )
    return {
        "attempted_sources": attempted_sources,
        "ready_docs": ready_count,
        "ready_chunks": sum(int(item.get("stored_vector_count") or 0) for item in ready_imports),
        "positive_cases": positive_count,
        "completed_cases": len(completed),
        "failed_cases": positive_count - len(completed),
        "recall_hits": recall_hits,
        "recall_at_3": round(_ratio(recall_hits, len(completed)), 4),
        "evidence_hits": evidence_hits,
        "evidence_hit_rate": round(_ratio(evidence_hits, len(completed)), 4),
        "negative_cases": len(negative_results),
        "negative_pass": negative_pass,
        "negative_pass_rate": round(_ratio(negative_pass, len(negative_results)), 4),
        "avg_latency_ms": round(statistics.mean(latencies), 2) if latencies else None,
        "verdict": "pass" if verdict else "fail",
        "criteria": {
            "attempted_sources_min": 20,
            "ready_docs_min": min_ready_docs,
            "positive_cases_min": min_positive_cases,
            "recall_at_3_min": 0.75,
            "evidence_hit_rate_min": 0.60,
            "negative_pass_required": True,
        },
    }


def _format_percent(value: float) -> str:
    return f"{value * 100:.2f}%"


def _build_report(payload: dict[str, Any]) -> str:
    metrics = payload["metrics"]
    import_results = payload["import_results"]
    cloud_results = payload["cloud_results"]
    negative_results = payload["negative_results"]
    generated_at = payload["generated_at"]

    lines = [
        "# 真实有机语料质量验收报告",
        "",
        f"- Generated at: `{generated_at}`",
        f"- Device UUID: `{payload['device_uuid']}`",
        "- Corpus: 真实公开网页，通过 `/api/v1/documents/import-link` 正常导入",
        "- Excluded: `local://rag_test_docs/*`、`rag_eval` seed、脚本内联构造正文",
        f"- Verdict: **{metrics['verdict']}**",
        "",
        "## Summary",
        "",
        "| Metric | Value |",
        "|---|---:|",
        f"| Attempted real URLs | {metrics['attempted_sources']} |",
        f"| Ready vectorized docs | {metrics['ready_docs']} |",
        f"| Ready Chroma chunks | {metrics['ready_chunks']} |",
        f"| Cloud positive cases | {metrics['completed_cases']}/{metrics['positive_cases']} |",
        f"| Cloud Recall@3 | {metrics['recall_hits']}/{metrics['completed_cases']} ({_format_percent(metrics['recall_at_3'])}) |",
        f"| EvidenceHit | {metrics['evidence_hits']}/{metrics['completed_cases']} ({_format_percent(metrics['evidence_hit_rate'])}) |",
        f"| Negative off-topic pass | {metrics['negative_pass']}/{metrics['negative_cases']} ({_format_percent(metrics['negative_pass_rate'])}) |",
        f"| Avg cloud latency ms | {metrics['avg_latency_ms'] if metrics['avg_latency_ms'] is not None else 'N/A'} |",
        "",
        "## Import Results",
        "",
        "| # | Kind | Site | Status | RAG | Chunks | Chars | Title | URL |",
        "|---:|---|---|---|---|---:|---:|---|---|",
    ]
    for index, item in enumerate(import_results, 1):
        source: OrganicSource = item["source"]
        status = str(item.get("status") or "failed")
        rag_status = str(item.get("rag_status") or item.get("error") or "")
        lines.append(
            "| {idx} | {kind} | {site} | {status} | {rag} | {chunks} | {chars} | {title} | {url} |".format(
                idx=index,
                kind=_md_cell(source.kind),
                site=_md_cell(source.site),
                status=_md_cell(status),
                rag=_md_cell(rag_status, 80),
                chunks=item.get("stored_vector_count") or 0,
                chars=item.get("content_chars") or 0,
                title=_md_cell(item.get("title") or item.get("error") or "-", 96),
                url=_md_cell(source.url),
            )
        )

    lines.extend(
        [
            "",
            "## Cloud Inline Cases",
            "",
            "| Case | Expected | Top | Recall@3 | Evidence | Returned | Latency | Matched keywords |",
            "|---|---|---|---|---|---:|---:|---|",
        ]
    )
    for result in cloud_results:
        lines.append(
            "| {case} | {expected} | {top} | {recall} | {evidence} | {returned} | {latency} | {keywords} |".format(
                case=result["id"],
                expected=_md_cell(result.get("expected_title") or "-", 64),
                top=_md_cell(result.get("top_title") or "-", 64),
                recall="pass" if result.get("recall_at_3") else "miss",
                evidence="pass" if result.get("evidence_hit") else "miss",
                returned=result.get("returned_count") or 0,
                latency=result.get("latency_ms") if result.get("latency_ms") is not None else "N/A",
                keywords=_md_cell(", ".join(result.get("matched_keywords") or []) or "-"),
            )
        )

    lines.extend(
        [
            "",
            "## Negative Cases",
            "",
            "| Case | Returned | Pass | Rationale |",
            "|---|---:|---|---|",
        ]
    )
    for result in negative_results:
        rationale = _md_cell(result.get("rationale") or "")
        lines.append(f"| {result['id']} | {result.get('returned_count') or 0} | {'pass' if result.get('passed') else 'miss'} | {rationale} |")

    lines.extend(
        [
            "",
            "## Local Evaluation Input",
            "",
            f"- Local cases JSON: `{payload['local_cases_path']}`",
            "- 下一步由 `frontend/scripts/eval_real_local_hybrid.ts --cases-file ... --source-prefix https://` 使用同一批真实 Chroma chunk 跑端侧 BM25/vector/hybrid 对比。",
            "",
            "## Boundaries",
            "",
            "- 本报告证明真实公开网页可走正常导入链路进入 documents + Chroma，并可被云端 inline RAG 抽检。",
            "- 本报告不等同于真实用户闭环；真实用户点击、反馈与盲测集仍需单独沉淀。",
            "- 若某些站点降级或失败，报告保留失败记录，不把失败 URL 从分母中静默移除。",
            "",
            "## Raw JSON",
            "",
            "```json",
            json.dumps(payload, ensure_ascii=False, indent=2, default=_json_default),
            "```",
            "",
        ]
    )
    return "\n".join(lines)


def _json_default(value: Any) -> Any:
    if isinstance(value, OrganicSource):
        return {
            "id": value.id,
            "kind": value.kind,
            "site": value.site,
            "url": value.url,
            "question": _json_default(value.question),
        }
    if isinstance(value, OrganicQuestion):
        return {
            "id": value.id,
            "query": value.query,
            "evidence_keywords": list(value.evidence_keywords),
            "rationale": value.rationale,
        }
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run real organic corpus RAG acceptance.")
    parser.add_argument("--device-uuid", default=DEFAULT_DEVICE_UUID)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--reset", action="store_true")
    parser.add_argument(
        "--confirm-device-uuid",
        default="",
        help="Must exactly match --device-uuid when --reset is used.",
    )
    parser.add_argument("--min-ready-docs", type=int, default=15)
    parser.add_argument("--min-positive-cases", type=int, default=15)
    parser.add_argument("--report", default=str(DEFAULT_REPORT_PATH))
    parser.add_argument("--json-output", default=str(DEFAULT_JSON_PATH))
    parser.add_argument("--local-cases-output", default=str(DEFAULT_LOCAL_CASES_PATH))
    parser.add_argument(
        "--use-env-proxy",
        action="store_true",
        help="Keep HTTP(S)_PROXY/ALL_PROXY environment variables for this run.",
    )
    args = parser.parse_args(argv)

    os.chdir(BACKEND_ROOT)

    proxy_snapshot: dict[str, str] = {}
    if not args.use_env_proxy:
        proxy_snapshot = _disable_env_proxy()
        if proxy_snapshot:
            print(f"[PROXY] disabled env proxy keys for this run: {', '.join(proxy_snapshot)}", flush=True)
        # Prime the cached Supabase client while env proxies are disabled.
        get_supabase_client()

    generated_at = datetime.now(timezone.utc).isoformat()
    report_path = Path(args.report).resolve()
    json_path = Path(args.json_output).resolve()
    local_cases_path = Path(args.local_cases_output).resolve()

    report_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    local_cases_path.parent.mkdir(parents=True, exist_ok=True)

    reset_result = {"documents": 0, "vectors": 0}
    if args.reset:
        try:
            validate_destructive_confirmation(
                device_uuid=args.device_uuid,
                confirm_device_uuid=args.confirm_device_uuid,
                operation="accept_organic_rag_quality --reset",
            )
        except ValueError as exc:
            print(f"[ERROR] {exc}", flush=True)
            return 2
        reset_result = _clear_device_data(args.device_uuid)
        print(f"[RESET] documents={reset_result['documents']} vectors={reset_result['vectors']}", flush=True)

    with TestClient(app) as api:
        import_results = _import_sources(
            api=api,
            device_uuid=args.device_uuid,
            sources=ORGANIC_SOURCES,
            limit=args.limit,
        )
        ready = _ready_imports(import_results)
        positive_cases = _build_positive_cases(ready)
        title_by_doc_id = {str(item["doc_id"]): str(item["title"]) for item in ready}
        cloud_results = _evaluate_cloud_cases(
            api=api,
            device_uuid=args.device_uuid,
            positive_cases=positive_cases,
        )
        _attach_top_titles(cloud_results, title_by_doc_id)
        negative_results = _evaluate_negative_cases(api=api, device_uuid=args.device_uuid)

    local_cases = _build_local_cases(ready)
    local_cases_path.write_text(json.dumps(local_cases, ensure_ascii=False, indent=2), encoding="utf-8")

    metrics = _compute_metrics(
        attempted_sources=len(import_results),
        ready_imports=ready,
        cloud_results=cloud_results,
        negative_results=negative_results,
        min_ready_docs=args.min_ready_docs,
        min_positive_cases=args.min_positive_cases,
    )
    payload: dict[str, Any] = {
        "generated_at": generated_at,
        "device_uuid": args.device_uuid,
        "reset": reset_result,
        "metrics": metrics,
        "import_results": import_results,
        "positive_cases": positive_cases,
        "cloud_results": cloud_results,
        "negative_results": negative_results,
        "local_cases_path": str(local_cases_path),
    }
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=_json_default), encoding="utf-8")
    report_path.write_text(_build_report(payload), encoding="utf-8")

    print(
        "[SUMMARY] verdict={verdict} ready={ready} chunks={chunks} recall={recall} evidence={evidence} negative={negative}".format(
            verdict=metrics["verdict"],
            ready=metrics["ready_docs"],
            chunks=metrics["ready_chunks"],
            recall=_format_percent(metrics["recall_at_3"]),
            evidence=_format_percent(metrics["evidence_hit_rate"]),
            negative=_format_percent(metrics["negative_pass_rate"]),
        ),
        flush=True,
    )
    print(f"[REPORT] {report_path}", flush=True)
    print(f"[JSON] {json_path}", flush=True)
    print(f"[LOCAL_CASES] {local_cases_path}", flush=True)
    return 0 if metrics["verdict"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
