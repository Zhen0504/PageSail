type JsonObject = Record<string, unknown>;

export type RagUserEventKind =
  | 'rag_exposure'
  | 'rag_hit_open'
  | 'rag_feedback'
  | 'reader_qa_submit'
  | 'reader_qa_answer'
  | 'reader_qa_feedback';

export type RagUserFeedbackValue = 'helpful' | 'not_helpful';

export type RagUserEventHit = {
  docId: string;
  chunkId: string | null;
  source: string | null;
  score: number | null;
  embeddingScore: number | null;
  rerankScore: number | null;
  sectionTitle: string | null;
  contentType: string | null;
  contentPreview: string;
};

export type RagUserEventSource = {
  docId: string;
  title: string;
  sourceType: 'current_doc' | 'rag_doc';
  ragHitSource: string | null;
  snippetPreview: string;
};

export type RagUserEvent = {
  id: string;
  kind: RagUserEventKind;
  createdAt: string;
  deviceUuid: string | null;
  documentId: string | null;
  documentTitle: string | null;
  paragraphId: string | null;
  paragraphPreview: string;
  hitSource: string | null;
  hitCount: number;
  hits: RagUserEventHit[];
  feedback?: RagUserFeedbackValue;
  qaItemId?: string | null;
  question?: string;
  answerPreview?: string;
  usedRag?: boolean;
  sources?: RagUserEventSource[];
  stage?: string | null;
};

export type RagUserEventsExport = {
  exportedAt: string | null;
  summary?: JsonObject;
  events: RagUserEvent[];
};

export type BlindSetHitCandidate = {
  rank: number;
  docId: string;
  chunkId: string | null;
  source: string | null;
  score: number | null;
  embeddingScore: number | null;
  rerankScore: number | null;
  sectionTitle: string | null;
  contentType: string | null;
  contentPreview: string;
};

export type BlindSetSourceCandidate = {
  rank: number;
  docId: string;
  title: string;
  sourceType: 'current_doc' | 'rag_doc';
  ragHitSource: string | null;
  snippetPreview: string;
};

type BlindSetCaseBase = {
  id: string;
  type: 'retrieval' | 'reader_qa';
  sourceEventIds: string[];
  sourceEventKinds: RagUserEventKind[];
  createdAt: string | null;
  deviceUuid: string | null;
  document: {
    id: string | null;
    title: string | null;
  };
  paragraph: {
    id: string | null;
    preview: string;
  };
  candidates: BlindSetHitCandidate[];
};

export type RetrievalBlindSetCase = BlindSetCaseBase & {
  type: 'retrieval';
  queryText: string;
  userSignal: {
    opened: boolean;
    feedback: RagUserFeedbackValue | null;
  };
  manualLabel: {
    includeInBlindSet: 'TODO';
    relevance: 'TODO: relevant | partial | irrelevant | invalid';
    expectedDocId: 'TODO';
    expectedChunkId: 'TODO';
    evidenceRank: 'TODO';
    failureReason: 'TODO';
    notes: 'TODO';
  };
};

export type ReaderQaBlindSetCase = BlindSetCaseBase & {
  type: 'reader_qa';
  qaItemId: string | null;
  question: string;
  answerPreview: string;
  usedRag: boolean | null;
  userFeedback: RagUserFeedbackValue | null;
  answerSources: BlindSetSourceCandidate[];
  manualLabel: {
    includeInBlindSet: 'TODO';
    questionType: 'TODO: factual | interpretive | invalid | out_of_scope';
    answerCorrectness: 'TODO: correct | partial | incorrect | refused_correctly';
    evidenceSupport: 'TODO: fully_supported | partially_supported | unsupported | not_applicable';
    expectedAnswer: 'TODO';
    expectedSourceDocIds: string[];
    expectedChunkIds: string[];
    failureReason: 'TODO';
    notes: 'TODO';
  };
};

export type BlindSetCase = RetrievalBlindSetCase | ReaderQaBlindSetCase;

export type BlindSetDraft = {
  generatedAt: string;
  sourceExportedAt: string | null;
  summary: {
    sourceEventCount: number;
    caseCount: number;
    retrievalCaseCount: number;
    readerQaCaseCount: number;
    helpfulFeedbackCount: number;
    notHelpfulFeedbackCount: number;
    byKind: Record<RagUserEventKind, number>;
  };
  cases: BlindSetCase[];
};

const EVENT_KINDS: RagUserEventKind[] = [
  'rag_exposure',
  'rag_hit_open',
  'rag_feedback',
  'reader_qa_submit',
  'reader_qa_answer',
  'reader_qa_feedback',
];

const isObject = (value: unknown): value is JsonObject =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const asBoolean = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

const asEventKind = (value: unknown): RagUserEventKind | null =>
  EVENT_KINDS.includes(value as RagUserEventKind) ? (value as RagUserEventKind) : null;

const asFeedback = (value: unknown): RagUserFeedbackValue | undefined =>
  value === 'helpful' || value === 'not_helpful' ? value : undefined;

const decodeSingleQuotedJsStringBody = (value: string): string =>
  value.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|["'\\bfnrt])/g, (match, escape: string) => {
    switch (escape) {
      case '"':
        return '"';
      case "'":
        return "'";
      case '\\':
        return '\\';
      case 'b':
        return '\b';
      case 'f':
        return '\f';
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      default:
        if (escape.startsWith('u')) {
          return String.fromCharCode(Number.parseInt(escape.slice(1), 16));
        }
        if (escape.startsWith('x')) {
          return String.fromCharCode(Number.parseInt(escape.slice(1), 16));
        }
        return match;
    }
  });

const parseJsonOrJsonString = (value: string): unknown => {
  const parsed = JSON.parse(value);
  return typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
};

export const parseRagUserEventsExport = (raw: string): RagUserEventsExport => {
  const trimmed = raw.trim();
  let parsed: unknown;
  try {
    parsed = parseJsonOrJsonString(trimmed);
  } catch {
    if (!trimmed.startsWith("'") || !trimmed.endsWith("'")) {
      throw new Error('Input is not valid JSON or a single-quoted exported JSON string.');
    }
    parsed = parseJsonOrJsonString(decodeSingleQuotedJsStringBody(trimmed.slice(1, -1)));
  }

  if (!isObject(parsed) || !Array.isArray(parsed.events)) {
    throw new Error('Input must contain an events array.');
  }

  return {
    exportedAt: asString(parsed.exportedAt),
    summary: isObject(parsed.summary) ? parsed.summary : undefined,
    events: parsed.events.map(normalizeEvent).filter((event): event is RagUserEvent => Boolean(event)),
  };
};

const normalizeHit = (value: unknown): RagUserEventHit | null => {
  if (!isObject(value)) {
    return null;
  }
  const docId = asString(value.docId);
  if (!docId) {
    return null;
  }
  return {
    docId,
    chunkId: asString(value.chunkId),
    source: asString(value.source),
    score: asNumber(value.score),
    embeddingScore: asNumber(value.embeddingScore),
    rerankScore: asNumber(value.rerankScore),
    sectionTitle: asString(value.sectionTitle),
    contentType: asString(value.contentType),
    contentPreview: asString(value.contentPreview) || '',
  };
};

const normalizeSource = (value: unknown): RagUserEventSource | null => {
  if (!isObject(value)) {
    return null;
  }
  const docId = asString(value.docId);
  const title = asString(value.title);
  if (!docId || !title) {
    return null;
  }
  return {
    docId,
    title,
    sourceType: value.sourceType === 'current_doc' ? 'current_doc' : 'rag_doc',
    ragHitSource: asString(value.ragHitSource),
    snippetPreview: asString(value.snippetPreview) || '',
  };
};

const normalizeEvent = (value: unknown): RagUserEvent | null => {
  if (!isObject(value)) {
    return null;
  }
  const id = asString(value.id);
  const kind = asEventKind(value.kind);
  const createdAt = asString(value.createdAt);
  if (!id || !kind || !createdAt) {
    return null;
  }
  const hits = Array.isArray(value.hits)
    ? value.hits.map(normalizeHit).filter((hit): hit is RagUserEventHit => Boolean(hit))
    : [];
  const sources = Array.isArray(value.sources)
    ? value.sources.map(normalizeSource).filter((source): source is RagUserEventSource => Boolean(source))
    : undefined;
  return {
    id,
    kind,
    createdAt,
    deviceUuid: asString(value.deviceUuid),
    documentId: asString(value.documentId),
    documentTitle: asString(value.documentTitle),
    paragraphId: asString(value.paragraphId),
    paragraphPreview: asString(value.paragraphPreview) || '',
    hitSource: asString(value.hitSource),
    hitCount: asNumber(value.hitCount) ?? hits.length,
    hits,
    feedback: asFeedback(value.feedback),
    qaItemId: asString(value.qaItemId),
    question: asString(value.question) || undefined,
    answerPreview: asString(value.answerPreview) || undefined,
    usedRag: asBoolean(value.usedRag) ?? undefined,
    sources,
    stage: asString(value.stage),
  };
};

const countByKind = (events: RagUserEvent[]): Record<RagUserEventKind, number> =>
  EVENT_KINDS.reduce(
    (acc, kind) => {
      acc[kind] = events.filter((event) => event.kind === kind).length;
      return acc;
    },
    {} as Record<RagUserEventKind, number>,
  );

const shortId = (id: string): string => id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'event';

const toHitCandidates = (hits: RagUserEventHit[]): BlindSetHitCandidate[] =>
  hits.map((hit, index) => ({
    rank: index + 1,
    docId: hit.docId,
    chunkId: hit.chunkId,
    source: hit.source,
    score: hit.score,
    embeddingScore: hit.embeddingScore,
    rerankScore: hit.rerankScore,
    sectionTitle: hit.sectionTitle,
    contentType: hit.contentType,
    contentPreview: hit.contentPreview,
  }));

const toSourceCandidates = (sources: RagUserEventSource[] | undefined): BlindSetSourceCandidate[] =>
  (sources || []).map((source, index) => ({
    rank: index + 1,
    docId: source.docId,
    title: source.title,
    sourceType: source.sourceType,
    ragHitSource: source.ragHitSource,
    snippetPreview: source.snippetPreview,
  }));

const baseFromEvent = (event: RagUserEvent, index: number, type: BlindSetCase['type']): BlindSetCaseBase => ({
  id: `user-${type}-${String(index + 1).padStart(3, '0')}-${shortId(event.id)}`,
  type,
  sourceEventIds: [event.id],
  sourceEventKinds: [event.kind],
  createdAt: event.createdAt,
  deviceUuid: event.deviceUuid,
  document: {
    id: event.documentId,
    title: event.documentTitle,
  },
  paragraph: {
    id: event.paragraphId,
    preview: event.paragraphPreview,
  },
  candidates: toHitCandidates(event.hits),
});

const makeRetrievalCase = (event: RagUserEvent, index: number): RetrievalBlindSetCase => ({
  ...baseFromEvent(event, index, 'retrieval'),
  type: 'retrieval',
  queryText: event.paragraphPreview,
  userSignal: {
    opened: event.kind === 'rag_hit_open',
    feedback: event.feedback || null,
  },
  manualLabel: {
    includeInBlindSet: 'TODO',
    relevance: 'TODO: relevant | partial | irrelevant | invalid',
    expectedDocId: 'TODO',
    expectedChunkId: 'TODO',
    evidenceRank: 'TODO',
    failureReason: 'TODO',
    notes: 'TODO',
  },
});

type QaGroup = {
  qaItemId: string;
  submit?: RagUserEvent;
  answer?: RagUserEvent;
  feedback?: RagUserEvent;
};

const qaGroupBaseEvent = (group: QaGroup): RagUserEvent | null =>
  group.feedback || group.answer || group.submit || null;

const makeReaderQaCase = (group: QaGroup, index: number): ReaderQaBlindSetCase | null => {
  const event = qaGroupBaseEvent(group);
  if (!event) {
    return null;
  }
  const sourceEvents = [group.submit, group.answer, group.feedback].filter((item): item is RagUserEvent =>
    Boolean(item),
  );
  return {
    ...baseFromEvent(event, index, 'reader_qa'),
    type: 'reader_qa',
    sourceEventIds: sourceEvents.map((item) => item.id),
    sourceEventKinds: sourceEvents.map((item) => item.kind),
    qaItemId: event.qaItemId || group.qaItemId,
    question: event.question || group.submit?.question || '',
    answerPreview: group.answer?.answerPreview || group.feedback?.answerPreview || '',
    usedRag: group.answer?.usedRag ?? group.feedback?.usedRag ?? group.submit?.usedRag ?? null,
    userFeedback: group.feedback?.feedback || null,
    answerSources: toSourceCandidates(group.answer?.sources || group.feedback?.sources),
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
  };
};

export const buildBlindSetDraftFromEvents = (
  payload: RagUserEventsExport,
  generatedAt = new Date().toISOString(),
): BlindSetDraft => {
  const retrievalCases = payload.events
    .filter((event) => event.kind === 'rag_feedback' || event.kind === 'rag_hit_open')
    .map(makeRetrievalCase);

  const qaGroups = new Map<string, QaGroup>();
  for (const event of payload.events) {
    if (!event.kind.startsWith('reader_qa_')) {
      continue;
    }
    const qaItemId = event.qaItemId || event.id;
    const group = qaGroups.get(qaItemId) || { qaItemId };
    if (event.kind === 'reader_qa_submit') {
      group.submit = event;
    } else if (event.kind === 'reader_qa_answer') {
      group.answer = event;
    } else if (event.kind === 'reader_qa_feedback') {
      group.feedback = event;
    }
    qaGroups.set(qaItemId, group);
  }

  const qaCases = Array.from(qaGroups.values())
    .map((group, index) => makeReaderQaCase(group, retrievalCases.length + index))
    .filter((item): item is ReaderQaBlindSetCase => Boolean(item));
  const cases = [...retrievalCases, ...qaCases];
  const byKind = countByKind(payload.events);

  return {
    generatedAt,
    sourceExportedAt: payload.exportedAt,
    summary: {
      sourceEventCount: payload.events.length,
      caseCount: cases.length,
      retrievalCaseCount: retrievalCases.length,
      readerQaCaseCount: qaCases.length,
      helpfulFeedbackCount: payload.events.filter((event) => event.feedback === 'helpful').length,
      notHelpfulFeedbackCount: payload.events.filter((event) => event.feedback === 'not_helpful').length,
      byKind,
    },
    cases,
  };
};

const escapeMarkdown = (value: string | null | undefined): string =>
  (value || '').replace(/\s+/g, ' ').trim() || '-';

const renderHit = (hit: BlindSetHitCandidate): string =>
  `${hit.rank}. ${escapeMarkdown(hit.sectionTitle)} | doc=${hit.docId} | chunk=${hit.chunkId || '-'} | source=${
    hit.source || '-'
  } | score=${hit.score ?? '-'}\n   ${escapeMarkdown(hit.contentPreview)}`;

const renderSource = (source: BlindSetSourceCandidate): string =>
  `${source.rank}. ${escapeMarkdown(source.title)} | doc=${source.docId} | type=${source.sourceType} | rag=${
    source.ragHitSource || '-'
  }\n   ${escapeMarkdown(source.snippetPreview)}`;

export const renderBlindSetDraftMarkdown = (draft: BlindSetDraft): string => {
  const lines: string[] = [
    '# RAG User Blind Set Draft',
    '',
    `Generated at: ${draft.generatedAt}`,
    `Source exported at: ${draft.sourceExportedAt || '-'}`,
    '',
    '## Summary',
    '',
    `- Source events: ${draft.summary.sourceEventCount}`,
    `- Cases: ${draft.summary.caseCount}`,
    `- Retrieval cases: ${draft.summary.retrievalCaseCount}`,
    `- Reader QA cases: ${draft.summary.readerQaCaseCount}`,
    `- Helpful feedback: ${draft.summary.helpfulFeedbackCount}`,
    `- Not helpful feedback: ${draft.summary.notHelpfulFeedbackCount}`,
    '',
    '## Manual Label Checklist',
    '',
    '- Fill every TODO field before treating this as a blind set.',
    '- Keep invalid or out-of-scope questions if they test refusal and grounding behavior.',
    '- Prefer expectedChunkId when a concrete evidence chunk can be identified.',
    '',
    '## Cases',
  ];

  for (const item of draft.cases) {
    lines.push('', `### ${item.id}`, '');
    lines.push(`- Type: ${item.type}`);
    lines.push(`- Events: ${item.sourceEventKinds.join(', ')} (${item.sourceEventIds.join(', ')})`);
    lines.push(`- Document: ${escapeMarkdown(item.document.title)} (${item.document.id || '-'})`);
    lines.push(`- Paragraph: ${item.paragraph.id || '-'} | ${escapeMarkdown(item.paragraph.preview)}`);

    if (item.type === 'retrieval') {
      lines.push(`- User signal: opened=${item.userSignal.opened}, feedback=${item.userSignal.feedback || '-'}`);
      lines.push(`- Query text: ${escapeMarkdown(item.queryText)}`);
      lines.push('- Manual label: relevance=TODO, expectedDocId=TODO, expectedChunkId=TODO, evidenceRank=TODO');
    } else {
      lines.push(`- QA item: ${item.qaItemId || '-'}`);
      lines.push(`- Question: ${escapeMarkdown(item.question)}`);
      lines.push(`- Answer: ${escapeMarkdown(item.answerPreview)}`);
      lines.push(`- Used RAG: ${item.usedRag ?? '-'}`);
      lines.push(`- User feedback: ${item.userFeedback || '-'}`);
      lines.push(
        '- Manual label: questionType=TODO, answerCorrectness=TODO, evidenceSupport=TODO, expectedAnswer=TODO',
      );
    }

    lines.push('', 'Candidate hits:');
    lines.push(...(item.candidates.length > 0 ? item.candidates.map(renderHit) : ['-']));
    if (item.type === 'reader_qa') {
      lines.push('', 'Answer sources:');
      lines.push(...(item.answerSources.length > 0 ? item.answerSources.map(renderSource) : ['-']));
    }
  }

  return `${lines.join('\n')}\n`;
};
