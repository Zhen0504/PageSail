/**
 * 端侧检索级 hybrid 对比结论判定（纯函数，无副作用，可单测）。
 *
 * 背景（守口径）：旧逻辑用 `deltaHitAt1 > 0 || deltaRecallAt3 > 0`（OR）合成单一
 * `hybrid_improved`，导致「Hit@1 持平、仅 Recall@3 +1」也被写成
 * 「有提升：Hit@1 13/15 -> 13/15」这种自相矛盾串；且「Hit@1 -1、Recall@3 +1」这类
 * 一升一降也会被误判成 improved。
 *
 * 本模块改为：分维度判定 Hit@1 / Recall@3，再合成一个克制的综合结论（含 mixed），
 * 并生成「分别陈述两个 delta + 标注提升/回退来源 case + 对比纯 vector」的写实文案。
 */

export type DeltaOutcome = 'improved' | 'tied' | 'regressed';

/**
 * 综合结论：
 * - improved：两维都不回退，且至少一维提升；
 * - regressed：两维都不提升，且至少一维回退；
 * - mixed：一维提升、一维回退；
 * - tied：两维都持平。
 */
export type HybridConclusion = 'improved' | 'tied' | 'regressed' | 'mixed';

export interface ModeScore {
  hitAt1: number;
  recallAt3: number;
  total: number;
}

export interface HybridConclusionInput {
  bm25?: ModeScore;
  hybrid?: ModeScore;
  vector?: { hitAt1: number; total: number };
  /** Recall@3 上由 BM25 miss → hybrid hit 的 case id（净提升来源） */
  recallImprovedCaseIds?: string[];
  /** Recall@3 上由 BM25 hit → hybrid miss 的 case id（回退来源） */
  recallRegressedCaseIds?: string[];
}

export interface HybridConclusionResult {
  conclusion: HybridConclusion;
  hitAt1Outcome: DeltaOutcome;
  recallAt3Outcome: DeltaOutcome;
  deltaHitAt1: number;
  deltaRecallAt3: number;
  conclusionLabel: string;
}

export const describeDelta = (delta: number): DeltaOutcome =>
  delta > 0 ? 'improved' : delta < 0 ? 'regressed' : 'tied';

const combineOutcome = (hit: DeltaOutcome, recall: DeltaOutcome): HybridConclusion => {
  const ups = [hit, recall].filter((outcome) => outcome === 'improved').length;
  const downs = [hit, recall].filter((outcome) => outcome === 'regressed').length;
  if (ups > 0 && downs > 0) {
    return 'mixed';
  }
  if (ups > 0) {
    return 'improved';
  }
  if (downs > 0) {
    return 'regressed';
  }
  return 'tied';
};

const joinCaseIds = (ids: string[] | undefined): string => {
  if (!ids || ids.length === 0) {
    return '';
  }
  if (ids.length === 1) {
    return `，仅 ${ids[0]}`;
  }
  return `，来自 ${ids.join('、')}`;
};

const describeDimension = (
  label: string,
  outcome: DeltaOutcome,
  before: number,
  after: number,
  total: number,
  sourceNote = '',
): string => {
  if (outcome === 'tied') {
    return `${label} 持平 ${after}/${total}`;
  }
  const delta = after - before;
  const sign = delta > 0 ? `+${delta}` : `${delta}`;
  return `${label} ${sign}/${total}（${before}/${total}→${after}/${total}${sourceNote}）`;
};

export const summarizeHybridConclusion = (
  input: HybridConclusionInput,
): HybridConclusionResult => {
  const bm25 = input.bm25 ?? { hitAt1: 0, recallAt3: 0, total: 0 };
  const hybrid = input.hybrid ?? { hitAt1: 0, recallAt3: 0, total: 0 };
  const total = hybrid.total || bm25.total || 0;

  const deltaHitAt1 = hybrid.hitAt1 - bm25.hitAt1;
  const deltaRecallAt3 = hybrid.recallAt3 - bm25.recallAt3;
  const hitAt1Outcome = describeDelta(deltaHitAt1);
  const recallAt3Outcome = describeDelta(deltaRecallAt3);
  const conclusion = combineOutcome(hitAt1Outcome, recallAt3Outcome);

  const recallSourceNote =
    recallAt3Outcome === 'improved'
      ? joinCaseIds(input.recallImprovedCaseIds)
      : recallAt3Outcome === 'regressed'
        ? joinCaseIds(input.recallRegressedCaseIds)
        : '';

  const hitText = describeDimension('Hit@1', hitAt1Outcome, bm25.hitAt1, hybrid.hitAt1, total);
  const recallText = describeDimension(
    'Recall@3',
    recallAt3Outcome,
    bm25.recallAt3,
    hybrid.recallAt3,
    total,
    recallSourceNote,
  );

  const vectorText = input.vector
    ? `；纯 vector 单独 Hit@1 ${input.vector.hitAt1}/${input.vector.total} ${
        input.vector.hitAt1 < bm25.hitAt1
          ? '低于'
          : input.vector.hitAt1 > bm25.hitAt1
            ? '高于'
            : '持平于'
      } BM25 ${bm25.hitAt1}/${bm25.total}`
    : '';

  const verdict =
    conclusion === 'mixed'
      ? '结论：Hit@1 与 Recall@3 升降互现，不构成净提升。'
      : conclusion === 'regressed'
        ? '结论：hybrid 低于 BM25。'
        : conclusion === 'tied'
          ? '结论：hybrid 与 BM25 持平。'
          : deltaHitAt1 + deltaRecallAt3 <= 1
            ? '结论：边际提升，样本过小，不足以证明端侧向量的普遍收益。'
            : '结论：hybrid 在当前样本上优于 BM25。';

  const conclusionLabel = `端侧检索级 hybrid（当前设备空间构造样本，${total} 例）：${hitText}；${recallText}${vectorText}。${verdict}`;

  return {
    conclusion,
    hitAt1Outcome,
    recallAt3Outcome,
    deltaHitAt1,
    deltaRecallAt3,
    conclusionLabel,
  };
};
