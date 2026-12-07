import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describeDelta, summarizeHybridConclusion } from './realLocalHybridConclusion';

test('describeDelta 三态判定', () => {
  assert.equal(describeDelta(2), 'improved');
  assert.equal(describeDelta(0), 'tied');
  assert.equal(describeDelta(-1), 'regressed');
});

test('守口径：Hit@1 持平 + Recall@3 +1 不得再写成「有提升：Hit@1 13/15 -> 13/15」', () => {
  const result = summarizeHybridConclusion({
    bm25: { hitAt1: 13, recallAt3: 13, total: 15 },
    hybrid: { hitAt1: 13, recallAt3: 14, total: 15 },
    vector: { hitAt1: 12, total: 15 },
    recallImprovedCaseIds: ['real-weak-interruption'],
  });

  assert.equal(result.hitAt1Outcome, 'tied');
  assert.equal(result.recallAt3Outcome, 'improved');
  assert.equal(result.deltaHitAt1, 0);
  assert.equal(result.deltaRecallAt3, 1);

  // 必须诚实暴露 Hit@1 持平
  assert.match(result.conclusionLabel, /Hit@1 持平 13\/15/);
  // 必须点出提升仅来自单条 case
  assert.match(result.conclusionLabel, /仅 real-weak-interruption/);
  // 必须点出纯 vector 单独弱于 BM25
  assert.match(result.conclusionLabel, /纯 vector 单独 Hit@1 12\/15 低于 BM25 13\/15/);
  // 必须如实定性为边际提升
  assert.match(result.conclusionLabel, /边际提升/);

  // 关键守口径：绝不出现「相等却说有提升」的自相矛盾串
  assert.ok(!/有提升/.test(result.conclusionLabel));
  assert.ok(!/Hit@1 13\/15 -> 13\/15/.test(result.conclusionLabel));
});

test('一升一降 → mixed（旧 OR 逻辑会误判 improved，此处钉死）', () => {
  const result = summarizeHybridConclusion({
    bm25: { hitAt1: 13, recallAt3: 13, total: 15 },
    hybrid: { hitAt1: 12, recallAt3: 14, total: 15 },
    recallImprovedCaseIds: ['case-up'],
    recallRegressedCaseIds: ['case-down'],
  });

  assert.equal(result.conclusion, 'mixed');
  assert.equal(result.hitAt1Outcome, 'regressed');
  assert.equal(result.recallAt3Outcome, 'improved');
  assert.match(result.conclusionLabel, /升降互现/);
});

test('两维都提升 → improved', () => {
  const result = summarizeHybridConclusion({
    bm25: { hitAt1: 10, recallAt3: 10, total: 15 },
    hybrid: { hitAt1: 13, recallAt3: 14, total: 15 },
  });

  assert.equal(result.conclusion, 'improved');
  assert.equal(result.hitAt1Outcome, 'improved');
  assert.equal(result.recallAt3Outcome, 'improved');
  assert.match(result.conclusionLabel, /优于 BM25/);
});

test('两维都持平 → tied', () => {
  const result = summarizeHybridConclusion({
    bm25: { hitAt1: 13, recallAt3: 13, total: 15 },
    hybrid: { hitAt1: 13, recallAt3: 13, total: 15 },
  });

  assert.equal(result.conclusion, 'tied');
  assert.equal(result.hitAt1Outcome, 'tied');
  assert.equal(result.recallAt3Outcome, 'tied');
  assert.match(result.conclusionLabel, /持平/);
});

test('两维都回退 → regressed', () => {
  const result = summarizeHybridConclusion({
    bm25: { hitAt1: 13, recallAt3: 14, total: 15 },
    hybrid: { hitAt1: 12, recallAt3: 13, total: 15 },
    recallRegressedCaseIds: ['case-down'],
  });

  assert.equal(result.conclusion, 'regressed');
  assert.equal(result.hitAt1Outcome, 'regressed');
  assert.equal(result.recallAt3Outcome, 'regressed');
  assert.match(result.conclusionLabel, /低于 BM25/);
});
