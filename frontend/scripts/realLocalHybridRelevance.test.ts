import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  bestRelevanceForDocIds,
  describeRelevance,
  relevanceForDocId,
  resolveRelevantEvalCases,
  type RelevanceEvalCase,
} from './realLocalHybridRelevance';

const docTitleById = new Map([
  ['doc-primary', '段落级触发策略与视口判定'],
  ['doc-neighbor', '断点续读与上下文连续性'],
  ['doc-other', '阅读体验指标体系与 A/B 测试'],
]);

test('resolveRelevantEvalCases resolves primary gold and graded near-neighbor docs', () => {
  const cases: RelevanceEvalCase[] = [
    {
      id: 'viewport',
      expectedTitle: '段落级触发策略与视口判定',
      relatedTitles: [
        {
          title: '断点续读与上下文连续性',
          relevance: 0.5,
          reason: '同属阅读位置和上下文连续性',
        },
      ],
    },
  ];

  const resolved = resolveRelevantEvalCases(cases, docTitleById);

  assert.equal(resolved.skippedCases.length, 0);
  assert.equal(resolved.cases[0]?.expectedDocId, 'doc-primary');
  assert.deepEqual(
    resolved.cases[0]?.relevantDocs.map((item) => [item.docId, item.relevance, item.isPrimary]),
    [
      ['doc-primary', 1, true],
      ['doc-neighbor', 0.5, false],
    ],
  );
});

test('resolveRelevantEvalCases can use explicit primary doc id when title lookup differs', () => {
  const cases: RelevanceEvalCase[] = [
    {
      id: 'explicit-doc-id',
      expectedTitle: '真实网页标题',
      expectedDocId: 'doc-primary',
    },
  ];

  const resolved = resolveRelevantEvalCases(cases, docTitleById);

  assert.equal(resolved.skippedCases.length, 0);
  assert.equal(resolved.cases.length, 1);
  assert.equal(resolved.cases[0]?.expectedDocId, 'doc-primary');
  assert.equal(resolved.cases[0]?.expectedTitle, '真实网页标题');
});

test('守口径：near-neighbor 命中给部分分，不再当作纯 miss', () => {
  const [resolved] = resolveRelevantEvalCases(
    [
      {
        id: 'viewport',
        expectedTitle: '段落级触发策略与视口判定',
        relatedTitles: [
          {
            title: '断点续读与上下文连续性',
            relevance: 0.5,
            reason: '合理近邻',
          },
        ],
      },
    ],
    docTitleById,
  ).cases;

  assert.equal(relevanceForDocId(resolved.relevantDocs, 'doc-primary'), 1);
  assert.equal(relevanceForDocId(resolved.relevantDocs, 'doc-neighbor'), 0.5);
  assert.equal(relevanceForDocId(resolved.relevantDocs, 'doc-other'), 0);
  assert.equal(bestRelevanceForDocIds(resolved.relevantDocs, ['doc-other', 'doc-neighbor']), 0.5);
  assert.equal(describeRelevance(1), 'primary');
  assert.equal(describeRelevance(0.5), 'near(0.50)');
  assert.equal(describeRelevance(0), 'miss');
});

test('missing primary skips the case; missing related title only records a warning field', () => {
  const resolved = resolveRelevantEvalCases(
    [
      {
        id: 'missing-primary',
        expectedTitle: '不存在的主标题',
      },
      {
        id: 'missing-related',
        expectedTitle: '段落级触发策略与视口判定',
        relatedTitles: [
          {
            title: '不存在的近邻标题',
            relevance: 0.5,
            reason: '测试缺失近邻不缩主分母',
          },
        ],
      },
    ],
    docTitleById,
  );

  assert.deepEqual(
    resolved.skippedCases.map((item) => item.id),
    ['missing-primary'],
  );
  assert.equal(resolved.cases.length, 1);
  assert.deepEqual(resolved.cases[0]?.missingRelatedTitles, ['不存在的近邻标题']);
  assert.equal(resolved.cases[0]?.expectedDocId, 'doc-primary');
});
