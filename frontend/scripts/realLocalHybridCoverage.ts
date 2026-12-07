/**
 * 端侧真实数据对比的「用例覆盖率」口径（纯函数，无副作用，可单测）。
 *
 * 背景（守口径）：`resolveExpectedDocIds` 在 expectedTitle 匹配不到 Chroma 文档时会
 * 静默 `return []` 跳过该用例，而 Summary 的分母只用 matched 数，容易被读成「x/x 全过」。
 * 本模块把「matched/total 覆盖率」显式化：不足 100% 时在报告与日志里打出醒目告警，
 * 杜绝「静默缩分母」。
 */

export interface CaseCoverage {
  matched: number;
  total: number;
  skipped: number;
  rate: number;
  isComplete: boolean;
  reportLine: string;
}

export const summarizeCaseCoverage = (matched: number, total: number): CaseCoverage => {
  const safeTotal = Math.max(0, total);
  const safeMatched = Math.max(0, Math.min(matched, safeTotal));
  const rate = safeTotal > 0 ? safeMatched / safeTotal : 0;
  const isComplete = safeMatched >= safeTotal;
  const pct = `${(rate * 100).toFixed(2)}%`;
  const reportLine = isComplete
    ? `Case coverage: ${safeMatched}/${safeTotal} (${pct})`
    : `Case coverage: ${safeMatched}/${safeTotal} (${pct}) ⚠️ 部分用例因 expectedTitle 未匹配被跳过，下方 Summary 分母仅为 matched，勿读成全过`;
  return {
    matched: safeMatched,
    total: safeTotal,
    skipped: safeTotal - safeMatched,
    rate,
    isComplete,
    reportLine,
  };
};
