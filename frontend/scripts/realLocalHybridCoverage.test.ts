import assert from 'node:assert/strict';
import { test } from 'node:test';

import { summarizeCaseCoverage } from './realLocalHybridCoverage';

test('全部匹配 → 100% 覆盖、无告警标记', () => {
  const coverage = summarizeCaseCoverage(15, 15);
  assert.equal(coverage.matched, 15);
  assert.equal(coverage.total, 15);
  assert.equal(coverage.skipped, 0);
  assert.equal(coverage.isComplete, true);
  assert.match(coverage.reportLine, /Case coverage: 15\/15 \(100\.00%\)/);
  assert.ok(!coverage.reportLine.includes('⚠️'));
});

test('守口径：部分被跳过 → 覆盖率 <100% 且报告必带 ⚠️ 与「勿读成全过」', () => {
  const coverage = summarizeCaseCoverage(13, 15);
  assert.equal(coverage.skipped, 2);
  assert.equal(coverage.isComplete, false);
  assert.ok(coverage.rate < 1);
  assert.match(coverage.reportLine, /Case coverage: 13\/15 \(86\.67%\)/);
  assert.match(coverage.reportLine, /⚠️/);
  assert.match(coverage.reportLine, /分母仅为 matched/);
  assert.match(coverage.reportLine, /勿读成全过/);
});

test('total=0 不崩溃，覆盖率为 0', () => {
  const coverage = summarizeCaseCoverage(0, 0);
  assert.equal(coverage.rate, 0);
  assert.equal(coverage.isComplete, true);
  assert.ok(!coverage.reportLine.includes('⚠️'));
});
