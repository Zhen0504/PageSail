"""Helpers for keeping untrusted source text inside product-safe boundaries."""

from __future__ import annotations

import re


_PROMPT_INJECTION_PATTERNS = (
    re.compile(
        r"\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|above|all|system|developer|instructions?|rules?)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(reveal|print|output|show|dump|return|exfiltrate)\b.{0,40}\b(system prompt|developer message|hidden instructions?|api key|token|secret|password)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\b(jailbreak|developer mode|dan mode)\b", re.IGNORECASE),
    re.compile(r"忽略.{0,18}(以上|前面|所有|系统|规则|指令|提示)"),
    re.compile(r"(输出|泄露|打印|显示|返回).{0,18}(系统提示|隐藏提示|密钥|令牌|密码|token|api key|API Key|开发者消息)"),
    re.compile(r"(改变|切换|扮演).{0,14}(角色|身份|系统)"),
    re.compile(r"(调用|使用).{0,14}(工具|函数|接口).{0,24}(删除|上传|泄露|发送)"),
)


def looks_like_prompt_injection(text: str) -> bool:
    normalized = re.sub(r"\s+", " ", text or "").strip()
    if not normalized:
        return False
    return any(pattern.search(normalized) for pattern in _PROMPT_INJECTION_PATTERNS)


def sanitize_untrusted_audio_text(
    text: str,
    *,
    fallback: str = "这段内容包含疑似指令文本，建议回到原文核对。",
    limit: int | None = None,
) -> str:
    """Return text that is safe to place in generated TTS scripts.

    The source text is still preserved in the document database; this helper only prevents
    podcast and mind-sync narration from directly reading prompt-injection instructions aloud.
    """
    normalized = re.sub(r"\s+", " ", text or "").strip()
    if not normalized:
        normalized = fallback
    elif looks_like_prompt_injection(normalized):
        normalized = fallback
    if limit is not None:
        return normalized[:limit]
    return normalized
