import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildBlindSetDraftFromEvents,
  parseRagUserEventsExport,
  renderBlindSetDraftMarkdown,
  type RagUserEventsExport,
} from './ragUserEventsBlindSet';

const makeHit = (rank: number) => ({
  docId: `doc-${rank}`,
  chunkId: `chunk-${rank}`,
  source: 'on_device_vector',
  score: 0.1 * rank,
  embeddingScore: 0.2 * rank,
  rerankScore: null,
  sectionTitle: `Section ${rank}`,
  contentType: 'paragraph',
  contentPreview: `Candidate ${rank}`,
});

const samplePayload = (): RagUserEventsExport => ({
  exportedAt: '2026-06-07T00:00:00.000Z',
  events: [
    {
      id: 'evt-rag-feedback',
      kind: 'rag_feedback',
      createdAt: '2026-06-07T00:00:01.000Z',
      deviceUuid: 'device-1',
      documentId: 'current-doc',
      documentTitle: 'Current Doc',
      paragraphId: 'p2',
      paragraphPreview: 'Paragraph two',
      hitSource: 'on_device_vector',
      hitCount: 2,
      hits: [makeHit(1), makeHit(2)],
      feedback: 'helpful',
      stage: 'cloud-done',
    },
    {
      id: 'evt-rag-open',
      kind: 'rag_hit_open',
      createdAt: '2026-06-07T00:00:02.000Z',
      deviceUuid: 'device-1',
      documentId: 'current-doc',
      documentTitle: 'Current Doc',
      paragraphId: 'p2',
      paragraphPreview: 'Paragraph two',
      hitSource: 'on_device_vector',
      hitCount: 1,
      hits: [makeHit(1)],
      stage: 'cloud-done',
    },
    {
      id: 'evt-qa-submit',
      kind: 'reader_qa_submit',
      createdAt: '2026-06-07T00:00:03.000Z',
      deviceUuid: 'device-1',
      documentId: 'current-doc',
      documentTitle: 'Current Doc',
      paragraphId: 'p2',
      paragraphPreview: 'Paragraph two',
      hitSource: 'on_device_vector',
      hitCount: 2,
      hits: [makeHit(1), makeHit(2)],
      qaItemId: 'qa-1',
      question: 'What does this paragraph say?',
      usedRag: true,
      stage: 'reader-qa',
    },
    {
      id: 'evt-qa-answer',
      kind: 'reader_qa_answer',
      createdAt: '2026-06-07T00:00:04.000Z',
      deviceUuid: 'device-1',
      documentId: 'current-doc',
      documentTitle: 'Current Doc',
      paragraphId: 'p2',
      paragraphPreview: 'Paragraph two',
      hitSource: 'on_device_vector',
      hitCount: 2,
      hits: [makeHit(1), makeHit(2)],
      qaItemId: 'qa-1',
      question: 'What does this paragraph say?',
      answerPreview: 'It explains the test setup.',
      usedRag: true,
      sources: [
        {
          docId: 'current-doc',
          title: 'Current Doc',
          sourceType: 'current_doc',
          ragHitSource: null,
          snippetPreview: 'Paragraph two',
        },
      ],
      stage: 'reader-qa',
    },
    {
      id: 'evt-p4-exposure',
      kind: 'rag_exposure',
      createdAt: '2026-06-07T00:00:05.000Z',
      deviceUuid: 'device-1',
      documentId: 'current-doc',
      documentTitle: 'Current Doc',
      paragraphId: 'p4',
      paragraphPreview: 'Paragraph four',
      hitSource: 'on_device_vector',
      hitCount: 1,
      hits: [makeHit(3)],
      stage: 'cloud-done',
    },
    {
      id: 'evt-qa-feedback',
      kind: 'reader_qa_feedback',
      createdAt: '2026-06-07T00:00:06.000Z',
      deviceUuid: 'device-1',
      documentId: 'current-doc',
      documentTitle: 'Current Doc',
      paragraphId: 'p2',
      paragraphPreview: 'Paragraph two',
      hitSource: 'on_device_vector',
      hitCount: 2,
      hits: [makeHit(1), makeHit(2)],
      feedback: 'helpful',
      qaItemId: 'qa-1',
      question: 'What does this paragraph say?',
      answerPreview: 'It explains the test setup.',
      usedRag: true,
      stage: 'reader-qa',
    },
  ],
});

test('parseRagUserEventsExport parses raw JSON payloads', () => {
  const parsed = parseRagUserEventsExport(JSON.stringify(samplePayload()));

  assert.equal(parsed.events.length, 6);
  assert.equal(parsed.events[0]?.kind, 'rag_feedback');
});

test('parseRagUserEventsExport parses single-quoted pasted console strings', () => {
  const json = JSON.stringify(samplePayload(), null, 2);
  const pastedConsoleString = `'${json.replace(/\n/g, '\\n')}'`;

  const parsed = parseRagUserEventsExport(pastedConsoleString);

  assert.equal(parsed.exportedAt, '2026-06-07T00:00:00.000Z');
  assert.equal(parsed.events.length, 6);
});

test('buildBlindSetDraftFromEvents combines QA lifecycle events and keeps feedback paragraph context', () => {
  const draft = buildBlindSetDraftFromEvents(samplePayload(), '2026-06-07T00:01:00.000Z');

  assert.equal(draft.summary.caseCount, 3);
  assert.equal(draft.summary.retrievalCaseCount, 2);
  assert.equal(draft.summary.readerQaCaseCount, 1);
  assert.equal(draft.summary.byKind.rag_exposure, 1);
  assert.equal(draft.summary.helpfulFeedbackCount, 2);

  const qaCase = draft.cases.find((item) => item.type === 'reader_qa');
  assert.ok(qaCase);
  assert.equal(qaCase.paragraph.id, 'p2');
  assert.equal(qaCase.userFeedback, 'helpful');
  assert.deepEqual(qaCase.sourceEventKinds, ['reader_qa_submit', 'reader_qa_answer', 'reader_qa_feedback']);
  assert.match(qaCase.manualLabel.answerCorrectness, /^TODO/);
});

test('renderBlindSetDraftMarkdown includes TODO labeling fields', () => {
  const draft = buildBlindSetDraftFromEvents(samplePayload(), '2026-06-07T00:01:00.000Z');
  const markdown = renderBlindSetDraftMarkdown(draft);

  assert.match(markdown, /RAG User Blind Set Draft/);
  assert.match(markdown, /Manual label/);
  assert.match(markdown, /expectedChunkId=TODO/);
  assert.match(markdown, /answerCorrectness=TODO/);
});
