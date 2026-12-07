import tempfile
import unittest
from pathlib import Path

from scripts import eval_rag


class EvalRagScriptTest(unittest.TestCase):
    def test_load_cases_and_summarize_fixture(self):
        cases = eval_rag.load_cases(eval_rag.DEFAULT_CASES_PATH)
        summary = eval_rag.summarize_cases(cases)

        self.assertGreaterEqual(summary["total"], 8)
        self.assertIn("markdown", summary["by_type"])
        self.assertIn("web_ready", summary["by_type"])
        self.assertEqual(summary["evidence_evaluable"], summary["total"])

    def test_evaluate_response_computes_recall_and_evidence_hit(self):
        case = eval_rag.RagEvalCase(
            id="case-1",
            query="如何同步向量？",
            source_type="rag",
            difficulty="medium",
            top_k=3,
            expected_doc_ids=("doc-target",),
            evidence_keywords=("doc_ids", "向量"),
        )
        result = eval_rag.evaluate_response(
            case,
            {
                "hits": [
                    {
                        "doc_id": "doc-target",
                        "chunk_id": "chunk-1",
                        "content": "pull-delta 可以通过 doc_ids 定向同步向量。",
                    }
                ],
                "trace": {"latency_ms": 12},
            },
        )

        self.assertTrue(result.recall_hit)
        self.assertTrue(result.evidence_hit)
        self.assertEqual(result.matched_keywords, ("doc_ids", "向量"))
        self.assertEqual(result.latency_ms, 12)

    def test_compute_metrics_skips_recall_when_expected_doc_ids_are_absent(self):
        case = eval_rag.RagEvalCase(
            id="case-2",
            query="Reader QA 是什么？",
            source_type="reader_qa",
            difficulty="easy",
            top_k=3,
            expected_doc_ids=(),
            evidence_keywords=("SSE",),
        )
        result = eval_rag.evaluate_response(
            case,
            {
                "hits": [
                    {
                        "doc_id": "doc-reader",
                        "chunk_id": "chunk-2",
                        "content": "Reader QA 通过 SSE 流式返回 delta。",
                    }
                ],
            },
            fallback_latency_ms=30,
        )
        metrics = eval_rag.compute_metrics((result,))

        self.assertEqual(metrics["recall_evaluable"], 0)
        self.assertIsNone(metrics["recall_at_k"])
        self.assertEqual(metrics["evidence_evaluable"], 1)
        self.assertEqual(metrics["evidence_hit_at_k"], 1.0)
        self.assertEqual(metrics["avg_latency_ms"], 30)

    def test_build_markdown_report_lists_missed_cases(self):
        case = eval_rag.RagEvalCase(
            id="case-3",
            query="网页质量如何治理？",
            source_type="web_degraded",
            difficulty="medium",
            top_k=3,
            expected_doc_ids=("doc-web",),
            evidence_keywords=("degraded",),
        )
        result = eval_rag.evaluate_response(case, {"hits": []}, fallback_latency_ms=5)
        report = eval_rag.build_markdown_report((result,), device_uuid="device-test")

        self.assertIn("Recall@K", report)
        self.assertIn("Failed Or Missed Cases", report)
        self.assertIn("case-3", report)

    def test_trace_thresholds_add_warnings(self):
        case = eval_rag.RagEvalCase(
            id="case-4",
            query="trace 如何验收？",
            source_type="rag",
            difficulty="medium",
            top_k=3,
            expected_doc_ids=("doc-trace",),
            evidence_keywords=("trace",),
        )
        result = eval_rag.evaluate_response(
            case,
            {
                "hits": [],
                "trace": {
                    "latency_ms": 1800,
                    "candidate_count": 0,
                    "returned_count": 0,
                    "rerank_enabled": True,
                    "rerank_applied": False,
                },
            },
            thresholds=eval_rag.TraceThresholds(
                max_latency_ms=1000,
                min_candidate_count=1,
                min_returned_count=1,
                require_rerank_applied=True,
            ),
        )

        self.assertIn("latency_ms 1800 > 1000", result.trace_warnings)
        self.assertIn("candidate_count 0 < 1", result.trace_warnings)
        self.assertIn("returned_count 0 < 1", result.trace_warnings)

    def test_build_rerank_comparison_report_summarizes_both_modes(self):
        case = eval_rag.RagEvalCase(
            id="case-5",
            query="rerank 对照怎么做？",
            source_type="rag",
            difficulty="medium",
            top_k=3,
            expected_doc_ids=("doc-rerank",),
            evidence_keywords=("rerank",),
        )
        off = eval_rag.evaluate_response(
            case,
            {
                "hits": [{"doc_id": "doc-rerank", "chunk_id": "chunk-off", "content": "rerank off"}],
                "trace": {"latency_ms": 10, "candidate_count": 3, "returned_count": 1},
            },
        )
        on = eval_rag.evaluate_response(
            case,
            {
                "hits": [{"doc_id": "doc-rerank", "chunk_id": "chunk-on", "content": "rerank on"}],
                "trace": {
                    "latency_ms": 12,
                    "candidate_count": 3,
                    "returned_count": 1,
                    "rerank_applied": True,
                },
            },
        )
        report = eval_rag.build_rerank_comparison_report((off,), (on,), device_uuid="device-test")

        self.assertIn("RAG Rerank Comparison Report", report)
        self.assertIn("rerank off", report)
        self.assertIn("rerank on", report)
        self.assertIn("case-5", report)

    def test_dry_run_main_accepts_temp_fixture(self):
        fixture = {
            "default_top_k": 3,
            "cases": [
                {
                    "id": "case-temp",
                    "query": "测试问题",
                    "source_type": "text",
                    "difficulty": "easy",
                    "evidence_keywords": ["测试"],
                }
            ],
        }
        with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as tmp:
            import json

            json.dump(fixture, tmp)
            path = Path(tmp.name)

        self.assertEqual(eval_rag.main(["--cases", str(path), "--dry-run"]), 0)

    def test_latency_delta_pct_computes_relative_change(self):
        self.assertEqual(eval_rag._latency_delta_pct(100.0, 200.0), 100.0)
        self.assertEqual(
            eval_rag._latency_delta_pct(296.40, 570.0),
            (570.0 - 296.40) / 296.40 * 100.0,
        )
        self.assertIsNone(eval_rag._latency_delta_pct(0, 100.0))
        self.assertIsNone(eval_rag._latency_delta_pct(None, 100.0))

    def test_rerank_recommendation_uses_real_latency_pct_not_hardcoded(self):
        disabled = {"recall_at_k": 1.0, "evidence_hit_at_k": 1.0, "avg_latency_ms": 100.0}
        enabled = {"recall_at_k": 1.0, "evidence_hit_at_k": 1.0, "avg_latency_ms": 200.0}
        text = eval_rag._rerank_recommendation(disabled, enabled)

        # 真实百分比（100→200 = +100.0%），不再硬编码「超过 30%」
        self.assertIn("+100.0%", text)
        self.assertNotIn("超过 30%", text)
        # 天花板集（baseline 满分）必须显式提示质量增益不可观测
        self.assertIn("天花板集", text)
        self.assertIn("质量持平", text)

    def test_rerank_recommendation_latency_pct_tracks_input(self):
        disabled = {"recall_at_k": 1.0, "evidence_hit_at_k": 1.0, "avg_latency_ms": 296.40}
        enabled = {"recall_at_k": 1.0, "evidence_hit_at_k": 1.0, "avg_latency_ms": 570.0}
        text = eval_rag._rerank_recommendation(disabled, enabled)

        # (570-296.40)/296.40 ≈ +92.3%，证明是按输入计算而非写死
        self.assertIn("92.3%", text)
        self.assertNotIn("超过 30%", text)

    def test_rerank_recommendation_skips_ceiling_note_when_not_full(self):
        disabled = {"recall_at_k": 0.8, "evidence_hit_at_k": 0.9, "avg_latency_ms": 100.0}
        enabled = {"recall_at_k": 0.8, "evidence_hit_at_k": 0.9, "avg_latency_ms": 110.0}
        text = eval_rag._rerank_recommendation(disabled, enabled)

        self.assertNotIn("天花板集", text)
        self.assertIn("+10.0%", text)


if __name__ == "__main__":
    unittest.main()
