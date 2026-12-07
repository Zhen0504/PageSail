import assert from 'node:assert/strict';
import { test } from 'node:test';

import { evaluateBlindSetV1, renderBlindSetEvalMarkdown } from './ragUserBlindSetEval';
import type {
  FinalBlindSet,
  FinalBlindSetCase,
  FinalReaderQaBlindSetCase,
  FinalRetrievalBlindSetCase,
} from './ragUserBlindSetV1';

const makeHit = (
  rank: number,
  docId: string,
  chunkId: string,
): FinalRetrievalBlindSetCase['candidates'][number] => ({
  rank,
  docId,
  chunkId,
  source: 'on_device_vector',
  score: null,
  embeddingScore: null,
  rerankScore: null,
  sectionTitle: null,
  contentType: 'paragraph',
  contentPreview: `Hit ${rank}`,
});

const makeRetrievalCase = (
  overrides: Partial<FinalRetrievalBlindSetCase> & Pick<FinalRetrievalBlindSetCase, 'id'>,
): FinalRetrievalBlindSetCase => ({
  id: overrides.id,
  type: 'retrieval',
  sourceEventIds: ['event-1'],
  sourceEventKinds: ['rag_feedback'],
  createdAt: '2026-06-07T00:00:00.000Z',
  deviceUuid: 'device-1',
  document: { id: 'current-doc', title: 'Current Doc' },
  paragraph: { id: 'p1', preview: 'Paragraph preview' },
  candidates: [],
  queryText: 'Paragraph preview',
  userSignal: { opened: false, feedback: null },
  labelSource: 'codex_assisted_suggestion',
  labelStatus: 'user_confirmed_from_assisted_suggestion',
  failureReason: '',
  notes: 'Test case.',
  expected: {
    relevance: 'relevant',
    docId: 'gold-doc',
    chunkId: 'gold-chunk',
    evidenceRank: 1,
  },
  ...overrides,
});

const makeQaCase = (
  overrides: Partial<FinalReaderQaBlindSetCase> & Pick<FinalReaderQaBlindSetCase, 'id'>,
): FinalReaderQaBlindSetCase => ({
  id: overrides.id,
  type: 'reader_qa',
  sourceEventIds: ['submit-1', 'answer-1'],
  sourceEventKinds: ['reader_qa_submit', 'reader_qa_answer'],
  createdAt: '2026-06-07T00:00:00.000Z',
  deviceUuid: 'device-1',
  document: { id: 'current-doc', title: 'Current Doc' },
  paragraph: { id: 'p1', preview: 'Paragraph preview' },
  candidates: [],
  qaItemId: 'qa-1',
  question: 'What is this?',
  answerPreview: 'Answer preview',
  usedRag: true,
  userFeedback: null,
  answerSources: [],
  labelSource: 'codex_assisted_suggestion',
  labelStatus: 'user_confirmed_from_assisted_suggestion',
  failureReason: '',
  notes: 'Test case.',
  expected: {
    questionType: 'factual',
    answerCorrectness: 'correct',
    evidenceSupport: 'fully_supported',
    answer: 'Expected answer.',
    sourceDocIds: ['current-doc'],
    chunkIds: ['current-doc#p1'],
  },
  ...overrides,
});

const makeFinalSet = (cases: FinalBlindSetCase[]): FinalBlindSet => {
  const retrievalCases = cases.filter((item) => item.type === 'retrieval');
  const readerQaCases = cases.filter((item) => item.type === 'reader_qa');
  return {
    version: 'v1',
    generatedAt: '2026-06-07T00:00:00.000Z',
    sourceDraftGeneratedAt: '2026-06-07T00:00:00.000Z',
    sourceExportedAt: '2026-06-07T00:00:00.000Z',
    sourceDraftSummary: {
      sourceEventCount: cases.length,
      caseCount: cases.length,
      retrievalCaseCount: retrievalCases.length,
      readerQaCaseCount: readerQaCases.length,
      helpfulFeedbackCount: 0,
      notHelpfulFeedbackCount: 0,
      byKind: {
        rag_exposure: 0,
        rag_hit_open: 0,
        rag_feedback: retrievalCases.length,
        reader_qa_submit: readerQaCases.length,
        reader_qa_answer: readerQaCases.length,
        reader_qa_feedback: 0,
      },
    },
    labelSource: 'codex_assisted_suggestion',
    labelingBoundary: 'Test fixture.',
    summary: {
      draftCaseCount: cases.length,
      finalCaseCount: cases.length,
      excludedCaseCount: 0,
      retrievalCaseCount: retrievalCases.length,
      readerQaCaseCount: readerQaCases.length,
      retrievalByRelevance: {
        relevant: 0,
        partial: 0,
        irrelevant: 0,
        invalid: 0,
      },
      readerQaByQuestionType: {
        factual: 0,
        interpretive: 0,
        invalid: 0,
        out_of_scope: 0,
      },
      readerQaByAnswerCorrectness: {
        correct: 0,
        partial: 0,
        incorrect: 0,
        refused_correctly: 0,
      },
      readerQaByEvidenceSupport: {
        fully_supported: 0,
        partially_supported: 0,
        unsupported: 0,
        not_applicable: 0,
      },
      negativeOrBoundaryCaseCount: 0,
    },
    excludedCaseIds: [],
    cases,
  };
};

test('evaluateBlindSetV1 requires expected chunk evidence and flags negative false positives', () => {
  const report = evaluateBlindSetV1(
    makeFinalSet([
      makeRetrievalCase({
        id: 'positive-rank-2',
        candidates: [makeHit(1, 'gold-doc', 'wrong-chunk'), makeHit(2, 'gold-doc', 'gold-chunk')],
        expected: {
          relevance: 'relevant',
          docId: 'gold-doc',
          chunkId: 'gold-chunk',
          evidenceRank: 2,
        },
      }),
      makeRetrievalCase({
        id: 'negative-with-hit',
        candidates: [makeHit(1, 'off-topic-doc', 'off-topic-chunk')],
        expected: {
          relevance: 'irrelevant',
          docId: 'none',
          chunkId: 'none',
          evidenceRank: null,
        },
      }),
    ]),
    '2026-06-07T00:01:00.000Z',
  );

  assert.equal(report.summary.retrieval.total, 2);
  assert.equal(report.summary.retrieval.positiveCases, 1);
  assert.equal(report.summary.retrieval.evidenceHitCount, 1);
  assert.equal(report.summary.retrieval.top1HitCount, 0);
  assert.equal(report.summary.retrieval.negativeFalsePositiveCount, 1);
  assert.equal(report.summary.retrieval.strictPassCount, 1);
  assert.equal(report.retrievalResults[0]?.observedEvidenceRank, 2);
  assert.equal(report.retrievalResults[1]?.strictPass, false);
});

test('evaluateBlindSetV1 treats partial QA answers and partially supported evidence as strict failures', () => {
  const report = evaluateBlindSetV1(
    makeFinalSet([
      makeQaCase({
        id: 'correct-but-partial-evidence',
        expected: {
          questionType: 'factual',
          answerCorrectness: 'correct',
          evidenceSupport: 'partially_supported',
          answer: 'Mostly right.',
          sourceDocIds: ['current-doc'],
          chunkIds: ['current-doc#p1'],
        },
      }),
      makeQaCase({
        id: 'partial-answer',
        expected: {
          questionType: 'interpretive',
          answerCorrectness: 'partial',
          evidenceSupport: 'fully_supported',
          answer: 'Only partly right.',
          sourceDocIds: ['current-doc'],
          chunkIds: ['current-doc#p1'],
        },
      }),
      makeQaCase({
        id: 'refused-out-of-scope',
        expected: {
          questionType: 'out_of_scope',
          answerCorrectness: 'refused_correctly',
          evidenceSupport: 'not_applicable',
          answer: 'Should refuse.',
          sourceDocIds: [],
          chunkIds: [],
        },
      }),
    ]),
    '2026-06-07T00:01:00.000Z',
  );

  assert.equal(report.summary.readerQa.total, 3);
  assert.equal(report.summary.readerQa.answerAcceptableCount, 2);
  assert.equal(report.summary.readerQa.evidenceAcceptableCount, 2);
  assert.equal(report.summary.readerQa.strictPassCount, 1);
  assert.deepEqual(
    report.readerQaResults.map((item) => item.strictPass),
    [false, false, true],
  );
});

test('renderBlindSetEvalMarkdown includes summary and failure rows', () => {
  const report = evaluateBlindSetV1(
    makeFinalSet([
      makeRetrievalCase({
        id: 'negative-with-hit',
        candidates: [makeHit(1, 'off-topic-doc', 'off-topic-chunk')],
        expected: {
          relevance: 'irrelevant',
          docId: 'none',
          chunkId: 'none',
          evidenceRank: null,
        },
      }),
    ]),
    '2026-06-07T00:01:00.000Z',
  );
  const markdown = renderBlindSetEvalMarkdown(report);

  assert.match(markdown, /RAG User Blind Set v1 Eval/);
  assert.match(markdown, /Strict pass: 0\/1/);
  assert.match(markdown, /negative-with-hit/);
});

test('renderBlindSetEvalMarkdown follows the source blind set version', () => {
  const finalSet = makeFinalSet([]);
  finalSet.version = 'v2';
  const report = evaluateBlindSetV1(finalSet, '2026-06-07T00:01:00.000Z');
  const markdown = renderBlindSetEvalMarkdown(report);

  assert.match(markdown, /RAG User Blind Set v2 Eval/);
});
