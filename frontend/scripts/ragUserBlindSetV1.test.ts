import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildFinalBlindSetV1,
  validateFinalBlindSet,
  type BlindSetLabelSuggestions,
} from './ragUserBlindSetV1';
import type { BlindSetDraft } from './ragUserEventsBlindSet';

const draft: BlindSetDraft = {
  generatedAt: '2026-06-07T00:00:00.000Z',
  sourceExportedAt: '2026-06-07T00:00:00.000Z',
  summary: {
    sourceEventCount: 6,
    caseCount: 3,
    retrievalCaseCount: 2,
    readerQaCaseCount: 1,
    helpfulFeedbackCount: 1,
    notHelpfulFeedbackCount: 1,
    byKind: {
      rag_exposure: 0,
      rag_hit_open: 1,
      rag_feedback: 1,
      reader_qa_submit: 1,
      reader_qa_answer: 1,
      reader_qa_feedback: 1,
    },
  },
  cases: [
    {
      id: 'retrieval-1',
      type: 'retrieval',
      sourceEventIds: ['event-1'],
      sourceEventKinds: ['rag_feedback'],
      createdAt: '2026-06-07T00:00:01.000Z',
      deviceUuid: 'device-1',
      document: { id: 'doc-1', title: 'Doc 1' },
      paragraph: { id: 'p1', preview: 'Current paragraph' },
      candidates: [
        {
          rank: 1,
          docId: 'doc-2',
          chunkId: 'chunk-1',
          source: 'on_device_vector',
          score: 0.9,
          embeddingScore: 0.8,
          rerankScore: null,
          sectionTitle: 'Evidence',
          contentType: 'paragraph',
          contentPreview: 'Evidence text',
        },
      ],
      queryText: 'Current paragraph',
      userSignal: { opened: false, feedback: 'helpful' },
      manualLabel: {
        includeInBlindSet: 'TODO',
        relevance: 'TODO: relevant | partial | irrelevant | invalid',
        expectedDocId: 'TODO',
        expectedChunkId: 'TODO',
        evidenceRank: 'TODO',
        failureReason: 'TODO',
        notes: 'TODO',
      },
    },
    {
      id: 'retrieval-duplicate',
      type: 'retrieval',
      sourceEventIds: ['event-2'],
      sourceEventKinds: ['rag_hit_open'],
      createdAt: '2026-06-07T00:00:02.000Z',
      deviceUuid: 'device-1',
      document: { id: 'doc-1', title: 'Doc 1' },
      paragraph: { id: 'p1', preview: 'Current paragraph' },
      candidates: [],
      queryText: 'Current paragraph',
      userSignal: { opened: true, feedback: null },
      manualLabel: {
        includeInBlindSet: 'TODO',
        relevance: 'TODO: relevant | partial | irrelevant | invalid',
        expectedDocId: 'TODO',
        expectedChunkId: 'TODO',
        evidenceRank: 'TODO',
        failureReason: 'TODO',
        notes: 'TODO',
      },
    },
    {
      id: 'qa-1',
      type: 'reader_qa',
      sourceEventIds: ['submit-1', 'answer-1', 'feedback-1'],
      sourceEventKinds: ['reader_qa_submit', 'reader_qa_answer', 'reader_qa_feedback'],
      createdAt: '2026-06-07T00:00:03.000Z',
      deviceUuid: 'device-1',
      document: { id: 'doc-1', title: 'Doc 1' },
      paragraph: { id: 'p2', preview: 'Question paragraph' },
      candidates: [],
      qaItemId: 'qa-item-1',
      question: 'What is this?',
      answerPreview: 'It explains the paragraph.',
      usedRag: true,
      userFeedback: 'helpful',
      answerSources: [],
      manualLabel: {
        includeInBlindSet: 'TODO',
        questionType: 'TODO: factual | interpretive | invalid | out_of_scope',
        answerCorrectness: 'TODO: correct | partial | incorrect | refused_correctly',
        evidenceSupport: 'TODO: fully_supported | partially_supported | unsupported | not_applicable',
        expectedAnswer: 'TODO',
        expectedSourceDocIds: [],
        expectedChunkIds: [],
        failureReason: 'TODO',
        notes: 'TODO',
      },
    },
  ],
};

const suggestions: BlindSetLabelSuggestions = {
  generatedAt: '2026-06-07T00:00:10.000Z',
  sourceDraft: 'draft.json',
  labelSource: 'codex_assisted_suggestion',
  labelingBoundary: 'User confirmed.',
  labels: [
    {
      caseId: 'retrieval-1',
      type: 'retrieval',
      includeInBlindSet: true,
      relevance: 'relevant',
      expectedDocId: 'doc-2',
      expectedChunkId: 'chunk-1',
      evidenceRank: 1,
      failureReason: '',
      notes: 'Good evidence.',
    },
    {
      caseId: 'retrieval-duplicate',
      type: 'retrieval',
      includeInBlindSet: false,
      relevance: 'relevant',
      expectedDocId: 'doc-2',
      expectedChunkId: 'chunk-1',
      evidenceRank: 1,
      failureReason: 'Duplicate.',
      notes: 'Excluded duplicate.',
    },
    {
      caseId: 'qa-1',
      type: 'reader_qa',
      includeInBlindSet: true,
      questionType: 'factual',
      answerCorrectness: 'correct',
      evidenceSupport: 'fully_supported',
      expectedAnswer: 'It should explain the paragraph.',
      expectedSourceDocIds: ['doc-1'],
      expectedChunkIds: ['doc-1#p2'],
      failureReason: '',
      notes: 'Good QA case.',
    },
  ],
};

test('buildFinalBlindSetV1 filters excluded cases and removes draft TODO labels', () => {
  const finalSet = buildFinalBlindSetV1(draft, suggestions, '2026-06-07T00:01:00.000Z');

  assert.equal(finalSet.version, 'v1');
  assert.equal(finalSet.summary.finalCaseCount, 2);
  assert.equal(finalSet.summary.excludedCaseCount, 1);
  assert.equal(finalSet.summary.retrievalCaseCount, 1);
  assert.equal(finalSet.summary.readerQaCaseCount, 1);
  assert.deepEqual(finalSet.excludedCaseIds, [{ id: 'retrieval-duplicate', reason: 'Duplicate.' }]);
  assert.ok(!JSON.stringify(finalSet).includes('TODO'));
});

test('buildFinalBlindSetV1 allows an explicit final set version for later blind sets', () => {
  const finalSet = buildFinalBlindSetV1(
    draft,
    {
      ...suggestions,
      finalSetVersion: 'v2',
    },
    '2026-06-07T00:01:00.000Z',
  );

  assert.equal(finalSet.version, 'v2');
});

test('validateFinalBlindSet rejects summary drift', () => {
  const finalSet = buildFinalBlindSetV1(draft, suggestions, '2026-06-07T00:01:00.000Z');
  finalSet.summary.finalCaseCount = 999;

  const validation = validateFinalBlindSet(finalSet);

  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some((error) => error.includes('summary')));
});

test('buildFinalBlindSetV1 rejects missing labels', () => {
  assert.throws(
    () =>
      buildFinalBlindSetV1(draft, {
        ...suggestions,
        labels: suggestions.labels.filter((label) => label.caseId !== 'qa-1'),
      }),
    /Missing label/,
  );
});
