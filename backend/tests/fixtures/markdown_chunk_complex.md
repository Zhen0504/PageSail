# 复赛 RAG 分块验证

## 标题层级与普通段落

这一段用于验证普通正文可以保留章节上下文。移动端阅读需要在当前段、邻近段和联想片段之间维持稳定关系，避免 RAG 召回丢失标题语义。

### 列表结构

- 第一项说明本地优先 RAG 需要先返回本地候选
- 第二项说明云端 rerank 可以作为增强排序
- 第三项说明 trace 需要记录候选数和返回数

### 表格结构

| 指标 | 期望 | 说明 |
| --- | --- | --- |
| Recall@K | 100% | 固定 seed 样本应命中预期文档 |
| EvidenceHit@K | 100% | 返回内容应包含证据关键词 |
| latency_ms | warning 可控 | 超过门槛时应标记 trace warning |

## 引用与代码

> Reader trace 只用于开发、QA 和答辩演示。
> 普通用户默认不应该看到工程化调试信息。

```python
def build_trace_summary(trace):
    return {
        "candidate_count": trace["candidate_count"],
        "returned_count": trace["returned_count"],
        "rerank_applied": trace["rerank_applied"],
    }
```

## 长段落压力

长段落验证内容开始。RAG 分块需要把过长正文拆成多个适合 embedding 的片段，同时每个片段仍然保留章节标题上下文。这里反复描述同一组约束：chunk 不应过长，section_title 不应丢失，content_type 应保持为 paragraph，段落中的关键词例如 长段压力标记 应在至少一个 chunk 中出现。为了触发拆分，这段继续扩写：移动端阅读里的知识联想会在滚动过程中不断触发，如果长段完全不拆，embedding 请求会变重；如果拆得过碎，召回时又会丢掉上下文。因此测试需要确认长段拆分后的每个 chunk 都小于安全阈值，并且仍带有 “复赛 RAG 分块验证 > 长段落压力” 的章节链路。继续补充文本让长度越过目标 chunk 大小：候选召回、rerank 排序、trace warning、Reader AI 问答、向量同步、Markdown 上传、网页正文净化、本地优先 RAG、离线回退、资源治理和复赛演示都需要共享一套可解释的分块 metadata。最后再加入一段用于确认重叠和截断边界的说明：长段压力标记 应该不会因为切片而完全消失，后续开发者一旦改动 splitter 参数，可以通过这个 fixture 快速发现回归。
