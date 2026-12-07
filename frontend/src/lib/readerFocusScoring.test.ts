import assert from 'node:assert/strict';
import test from 'node:test';

import {
  pickFocusedReaderParagraph,
  scoreReaderFocusCandidate,
  selectReaderFocusCandidateIds,
  type ReaderFocusCandidate,
} from './readerFocusScoring';

const viewportHeight = 800;

const candidate = (
  id: string,
  top: number,
  bottom: number,
  text = `段落 ${id}`,
): ReaderFocusCandidate => ({
  id,
  text,
  top,
  bottom,
});

test('pickFocusedReaderParagraph scores the first visible paragraph near the viewport anchor', () => {
  const focused = pickFocusedReaderParagraph(
    [
      candidate('p1', 12, 260, '首段内容'),
      candidate('p2', 650, 760, '较远段落'),
    ],
    viewportHeight,
  );

  assert.equal(focused?.id, 'p1');
  assert.equal(focused?.text, '首段内容');
  assert.ok((focused?.visiblePixels || 0) > 0);
});

test('pickFocusedReaderParagraph prefers the first visible paragraph at document start', () => {
  const focused = pickFocusedReaderParagraph(
    [
      candidate('p1', 92, 190, '首段内容'),
      candidate('p2', 245, 390, '第二段更接近默认锚点'),
    ],
    viewportHeight,
    { isAtDocumentStart: true },
  );

  assert.equal(focused?.id, 'p1');
  assert.equal(focused?.text, '首段内容');
});

test('pickFocusedReaderParagraph keeps the tail paragraph when previous paragraphs are out of view', () => {
  const focused = pickFocusedReaderParagraph(
    [
      candidate('p8', -260, 70, '上一段已经离开视口'),
      candidate('p9', 610, 790, '尾段内容'),
    ],
    viewportHeight,
  );

  assert.equal(focused?.id, 'p9');
  assert.equal(focused?.text, '尾段内容');
});

test('pickFocusedReaderParagraph keeps scoring at document end instead of forcing tail paragraph', () => {
  const focused = pickFocusedReaderParagraph(
    [
      candidate('p8', 250, 430, '倒数第二段更接近默认锚点'),
      candidate('p9', 610, 770, '尾段内容'),
    ],
    viewportHeight,
    { isAtDocumentEnd: true },
  );

  assert.equal(focused?.id, 'p8');
  assert.equal(focused?.text, '倒数第二段更接近默认锚点');
});

test('pickFocusedReaderParagraph keeps the paragraph nearest anchor near document end', () => {
  const focused = pickFocusedReaderParagraph(
    [
      candidate('p3', 250, 430, '第三段应该稳定触发'),
      candidate('p4', 560, 760, '文末段落不应只因接近底部抢焦点'),
    ],
    viewportHeight,
    { isAtDocumentEnd: true },
  );

  assert.equal(focused?.id, 'p3');
});

test('scoreReaderFocusCandidate treats a long paragraph containing the anchor as centered', () => {
  const longParagraph = scoreReaderFocusCandidate(
    candidate('p-long', -420, 760, '长段内容'),
    viewportHeight,
  );
  const shortParagraph = scoreReaderFocusCandidate(
    candidate('p-short', 330, 410, '短段内容'),
    viewportHeight,
  );

  assert.equal(longParagraph?.distanceFromAnchor, 0);
  assert.ok((longParagraph?.score || 0) > (shortParagraph?.score || 0));
});

test('pickFocusedReaderParagraph ignores empty and invisible paragraph candidates', () => {
  const focused = pickFocusedReaderParagraph(
    [
      candidate('p-empty', 120, 220, '   '),
      candidate('p-hidden', -120, 40, '不可见段落'),
      candidate('p-visible', 260, 360, '可见段落'),
    ],
    viewportHeight,
  );

  assert.equal(focused?.id, 'p-visible');
});

test('selectReaderFocusCandidateIds keeps only visible paragraph ids in document order', () => {
  assert.deepEqual(
    selectReaderFocusCandidateIds({
      visibleIds: ['p9', 'p2', 'p2', 'bad', 'p99'],
      totalParagraphs: 20,
    }),
    ['p2', 'p9'],
  );
});

test('selectReaderFocusCandidateIds falls back to a bounded window around active paragraph', () => {
  assert.deepEqual(
    selectReaderFocusCandidateIds({
      visibleIds: [],
      activeParagraphId: 'p50',
      totalParagraphs: 100,
      fallbackWindow: 2,
    }),
    ['p48', 'p49', 'p50', 'p51', 'p52'],
  );
});

test('selectReaderFocusCandidateIds supports stable paragraph ids with explicit order', () => {
  assert.deepEqual(
    selectReaderFocusCandidateIds({
      visibleIds: ['rvp-c', 'rvp-a'],
      orderedParagraphIds: ['rvp-a', 'rvp-b', 'rvp-c'],
      totalParagraphs: 3,
    }),
    ['rvp-a', 'rvp-c'],
  );
  assert.deepEqual(
    selectReaderFocusCandidateIds({
      visibleIds: [],
      orderedParagraphIds: ['rvp-a', 'rvp-b', 'rvp-c'],
      activeParagraphId: 'rvp-b',
      totalParagraphs: 3,
      fallbackWindow: 1,
    }),
    ['rvp-a', 'rvp-b', 'rvp-c'],
  );
});
