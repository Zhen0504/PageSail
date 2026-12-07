import type {
  BlindSetCase,
  BlindSetDraft,
  ReaderQaBlindSetCase,
  RetrievalBlindSetCase,
} from './ragUserEventsBlindSet';

type CaseType = 'retrieval' | 'reader_qa';
type RetrievalRelevance = 'relevant' | 'partial' | 'irrelevant' | 'invalid';
type QuestionType = 'factual' | 'interpretive' | 'invalid' | 'out_of_scope';
type AnswerCorrectness = 'correct' | 'partial' | 'incorrect' | 'refused_correctly';
type EvidenceSupport = 'fully_supported' | 'partially_supported' | 'unsupported' | 'not_applicable';
type FinalLabelStatus = 'user_confirmed_from_assisted_suggestion' | 'persona_simulated_generated_label';

type BaseLabel = {
  caseId: string;
  type: CaseType;
  includeInBlindSet: boolean;
  failureReason: string;
  notes: string;
};

export type RetrievalBlindSetLabel = BaseLabel & {
  type: 'retrieval';
  relevance: RetrievalRelevance;
  expectedDocId: string;
  expectedChunkId: string;
  evidenceRank: number | null;
};

export type ReaderQaBlindSetLabel = BaseLabel & {
  type: 'reader_qa';
  questionType: QuestionType;
  answerCorrectness: AnswerCorrectness;
  evidenceSupport: EvidenceSupport;
  expectedAnswer: string;
  expectedSourceDocIds: string[];
  expectedChunkIds: string[];
};

export type BlindSetLabel = RetrievalBlindSetLabel | ReaderQaBlindSetLabel;

export type BlindSetLabelSuggestions = {
  generatedAt: string;
  sourceDraft: string;
  finalSetVersion?: string;
  labelSource: string;
  finalLabelStatus?: FinalLabelStatus;
  labelingBoundary: string;
  summary?: Record<string, unknown>;
  labels: BlindSetLabel[];
};

type FinalCaseBase = Omit<BlindSetCase, 'manualLabel'> & {
  labelSource: string;
  labelStatus: FinalLabelStatus;
  failureReason: string;
  notes: string;
};

export type FinalRetrievalBlindSetCase = Omit<FinalCaseBase, 'type'> &
  Omit<RetrievalBlindSetCase, 'manualLabel' | keyof FinalCaseBase> & {
    type: 'retrieval';
    expected: {
      relevance: RetrievalRelevance;
      docId: string;
      chunkId: string;
      evidenceRank: number | null;
    };
  };

export type FinalReaderQaBlindSetCase = Omit<FinalCaseBase, 'type'> &
  Omit<ReaderQaBlindSetCase, 'manualLabel' | keyof FinalCaseBase> & {
    type: 'reader_qa';
    expected: {
      questionType: QuestionType;
      answerCorrectness: AnswerCorrectness;
      evidenceSupport: EvidenceSupport;
      answer: string;
      sourceDocIds: string[];
      chunkIds: string[];
    };
  };

export type FinalBlindSetCase = FinalRetrievalBlindSetCase | FinalReaderQaBlindSetCase;

export type FinalBlindSet = {
  version: string;
  generatedAt: string;
  sourceDraftGeneratedAt: string;
  sourceExportedAt: string | null;
  sourceDraftSummary: BlindSetDraft['summary'];
  labelSource: string;
  labelingBoundary: string;
  summary: {
    draftCaseCount: number;
    finalCaseCount: number;
    excludedCaseCount: number;
    retrievalCaseCount: number;
    readerQaCaseCount: number;
    retrievalByRelevance: Record<RetrievalRelevance, number>;
    readerQaByQuestionType: Record<QuestionType, number>;
    readerQaByAnswerCorrectness: Record<AnswerCorrectness, number>;
    readerQaByEvidenceSupport: Record<EvidenceSupport, number>;
    negativeOrBoundaryCaseCount: number;
  };
  excludedCaseIds: Array<{
    id: string;
    reason: string;
  }>;
  cases: FinalBlindSetCase[];
};

export type FinalBlindSetValidation = {
  ok: boolean;
  errors: string[];
  summary: FinalBlindSet['summary'];
};

const RETRIEVAL_RELEVANCE: RetrievalRelevance[] = ['relevant', 'partial', 'irrelevant', 'invalid'];
const QUESTION_TYPES: QuestionType[] = ['factual', 'interpretive', 'invalid', 'out_of_scope'];
const ANSWER_CORRECTNESS: AnswerCorrectness[] = ['correct', 'partial', 'incorrect', 'refused_correctly'];
const EVIDENCE_SUPPORT: EvidenceSupport[] = [
  'fully_supported',
  'partially_supported',
  'unsupported',
  'not_applicable',
];

const emptyCount = <T extends string>(values: T[]): Record<T, number> =>
  values.reduce(
    (acc, value) => {
      acc[value] = 0;
      return acc;
    },
    {} as Record<T, number>,
  );

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

const hasTodo = (value: unknown): boolean => JSON.stringify(value).includes('TODO');

const assertNever = (value: never): never => {
  throw new Error(`Unhandled value: ${JSON.stringify(value)}`);
};

const validateLabelShape = (label: BlindSetLabel): string[] => {
  const errors: string[] = [];
  if (!isNonEmptyString(label.caseId)) {
    errors.push('Label is missing caseId.');
  }
  if (typeof label.includeInBlindSet !== 'boolean') {
    errors.push(`Label ${label.caseId} includeInBlindSet must be boolean.`);
  }
  if (hasTodo(label)) {
    errors.push(`Label ${label.caseId} still contains TODO.`);
  }
  if (!label.includeInBlindSet) {
    return errors;
  }
  if (!isNonEmptyString(label.notes)) {
    errors.push(`Included label ${label.caseId} must include notes.`);
  }
  if (label.type === 'retrieval') {
    if (!RETRIEVAL_RELEVANCE.includes(label.relevance)) {
      errors.push(`Retrieval label ${label.caseId} has invalid relevance ${String(label.relevance)}.`);
    }
    if (!isNonEmptyString(label.expectedDocId)) {
      errors.push(`Retrieval label ${label.caseId} is missing expectedDocId.`);
    }
    if (!isNonEmptyString(label.expectedChunkId)) {
      errors.push(`Retrieval label ${label.caseId} is missing expectedChunkId.`);
    }
    if (label.evidenceRank !== null && (!Number.isInteger(label.evidenceRank) || label.evidenceRank < 1)) {
      errors.push(`Retrieval label ${label.caseId} has invalid evidenceRank.`);
    }
  } else if (label.type === 'reader_qa') {
    if (!QUESTION_TYPES.includes(label.questionType)) {
      errors.push(`QA label ${label.caseId} has invalid questionType ${String(label.questionType)}.`);
    }
    if (!ANSWER_CORRECTNESS.includes(label.answerCorrectness)) {
      errors.push(`QA label ${label.caseId} has invalid answerCorrectness ${String(label.answerCorrectness)}.`);
    }
    if (!EVIDENCE_SUPPORT.includes(label.evidenceSupport)) {
      errors.push(`QA label ${label.caseId} has invalid evidenceSupport ${String(label.evidenceSupport)}.`);
    }
    if (!isNonEmptyString(label.expectedAnswer)) {
      errors.push(`QA label ${label.caseId} is missing expectedAnswer.`);
    }
    if (!Array.isArray(label.expectedSourceDocIds)) {
      errors.push(`QA label ${label.caseId} expectedSourceDocIds must be an array.`);
    }
    if (!Array.isArray(label.expectedChunkIds)) {
      errors.push(`QA label ${label.caseId} expectedChunkIds must be an array.`);
    }
  } else {
    assertNever(label);
  }
  return errors;
};

const labelMapFromSuggestions = (draft: BlindSetDraft, suggestions: BlindSetLabelSuggestions) => {
  const errors: string[] = [];
  const caseIds = new Set(draft.cases.map((item) => item.id));
  const labelByCaseId = new Map<string, BlindSetLabel>();
  for (const label of suggestions.labels) {
    if (labelByCaseId.has(label.caseId)) {
      errors.push(`Duplicate label for case ${label.caseId}.`);
    }
    if (!caseIds.has(label.caseId)) {
      errors.push(`Label references unknown case ${label.caseId}.`);
    }
    labelByCaseId.set(label.caseId, label);
    errors.push(...validateLabelShape(label));
  }
  for (const item of draft.cases) {
    if (!labelByCaseId.has(item.id)) {
      errors.push(`Missing label for case ${item.id}.`);
    }
  }
  return { labelByCaseId, errors };
};

const buildRetrievalCase = (
  item: RetrievalBlindSetCase,
  label: RetrievalBlindSetLabel,
  labelSource: string,
  labelStatus: FinalLabelStatus,
): FinalRetrievalBlindSetCase => {
  const { manualLabel: _manualLabel, ...rest } = item;
  return {
    ...rest,
    labelSource,
    labelStatus,
    failureReason: label.failureReason,
    notes: label.notes,
    expected: {
      relevance: label.relevance,
      docId: label.expectedDocId,
      chunkId: label.expectedChunkId,
      evidenceRank: label.evidenceRank,
    },
  };
};

const buildReaderQaCase = (
  item: ReaderQaBlindSetCase,
  label: ReaderQaBlindSetLabel,
  labelSource: string,
  labelStatus: FinalLabelStatus,
): FinalReaderQaBlindSetCase => {
  const { manualLabel: _manualLabel, ...rest } = item;
  return {
    ...rest,
    labelSource,
    labelStatus,
    failureReason: label.failureReason,
    notes: label.notes,
    expected: {
      questionType: label.questionType,
      answerCorrectness: label.answerCorrectness,
      evidenceSupport: label.evidenceSupport,
      answer: label.expectedAnswer,
      sourceDocIds: label.expectedSourceDocIds,
      chunkIds: label.expectedChunkIds,
    },
  };
};

const isNegativeOrBoundary = (item: FinalBlindSetCase): boolean => {
  if (item.type === 'retrieval') {
    return item.expected.relevance === 'irrelevant' || item.expected.relevance === 'invalid';
  }
  return (
    item.expected.questionType === 'invalid' ||
    item.expected.questionType === 'out_of_scope' ||
    item.expected.answerCorrectness === 'incorrect' ||
    item.expected.evidenceSupport === 'unsupported'
  );
};

const summarizeFinalCases = (
  draftCaseCount: number,
  cases: FinalBlindSetCase[],
  excludedCaseIds: FinalBlindSet['excludedCaseIds'],
): FinalBlindSet['summary'] => {
  const retrievalByRelevance = emptyCount(RETRIEVAL_RELEVANCE);
  const readerQaByQuestionType = emptyCount(QUESTION_TYPES);
  const readerQaByAnswerCorrectness = emptyCount(ANSWER_CORRECTNESS);
  const readerQaByEvidenceSupport = emptyCount(EVIDENCE_SUPPORT);
  for (const item of cases) {
    if (item.type === 'retrieval') {
      retrievalByRelevance[item.expected.relevance] += 1;
    } else {
      readerQaByQuestionType[item.expected.questionType] += 1;
      readerQaByAnswerCorrectness[item.expected.answerCorrectness] += 1;
      readerQaByEvidenceSupport[item.expected.evidenceSupport] += 1;
    }
  }
  return {
    draftCaseCount,
    finalCaseCount: cases.length,
    excludedCaseCount: excludedCaseIds.length,
    retrievalCaseCount: cases.filter((item) => item.type === 'retrieval').length,
    readerQaCaseCount: cases.filter((item) => item.type === 'reader_qa').length,
    retrievalByRelevance,
    readerQaByQuestionType,
    readerQaByAnswerCorrectness,
    readerQaByEvidenceSupport,
    negativeOrBoundaryCaseCount: cases.filter(isNegativeOrBoundary).length,
  };
};

export const buildFinalBlindSetV1 = (
  draft: BlindSetDraft,
  suggestions: BlindSetLabelSuggestions,
  generatedAt = new Date().toISOString(),
): FinalBlindSet => {
  const { labelByCaseId, errors } = labelMapFromSuggestions(draft, suggestions);
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  const cases: FinalBlindSetCase[] = [];
  const excludedCaseIds: FinalBlindSet['excludedCaseIds'] = [];
  const labelStatus = suggestions.finalLabelStatus || 'user_confirmed_from_assisted_suggestion';
  for (const item of draft.cases) {
    const label = labelByCaseId.get(item.id);
    if (!label) {
      throw new Error(`Missing label for case ${item.id}.`);
    }
    if (!label.includeInBlindSet) {
      excludedCaseIds.push({ id: item.id, reason: label.failureReason || label.notes || 'Excluded by label.' });
      continue;
    }
    if (item.type !== label.type) {
      throw new Error(`Case ${item.id} type mismatch: draft=${item.type}, label=${label.type}.`);
    }
    if (item.type === 'retrieval' && label.type === 'retrieval') {
      cases.push(buildRetrievalCase(item, label, suggestions.labelSource, labelStatus));
    } else if (item.type === 'reader_qa' && label.type === 'reader_qa') {
      cases.push(buildReaderQaCase(item, label, suggestions.labelSource, labelStatus));
    } else {
      throw new Error(`Case ${item.id} has unsupported type combination.`);
    }
  }

  const summary = summarizeFinalCases(draft.cases.length, cases, excludedCaseIds);
  const finalSet: FinalBlindSet = {
    version: suggestions.finalSetVersion || 'v1',
    generatedAt,
    sourceDraftGeneratedAt: draft.generatedAt,
    sourceExportedAt: draft.sourceExportedAt,
    sourceDraftSummary: draft.summary,
    labelSource: suggestions.labelSource,
    labelingBoundary: suggestions.labelingBoundary,
    summary,
    excludedCaseIds,
    cases,
  };
  const validation = validateFinalBlindSet(finalSet);
  if (!validation.ok) {
    throw new Error(validation.errors.join('\n'));
  }
  return finalSet;
};

export const validateFinalBlindSet = (finalSet: FinalBlindSet): FinalBlindSetValidation => {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const item of finalSet.cases) {
    if (ids.has(item.id)) {
      errors.push(`Duplicate final case id ${item.id}.`);
    }
    ids.add(item.id);
    if (hasTodo(item)) {
      errors.push(`Final case ${item.id} still contains TODO.`);
    }
    if (item.type === 'retrieval') {
      if (!RETRIEVAL_RELEVANCE.includes(item.expected.relevance)) {
        errors.push(`Final retrieval case ${item.id} has invalid relevance.`);
      }
      if (!isNonEmptyString(item.expected.docId) || !isNonEmptyString(item.expected.chunkId)) {
        errors.push(`Final retrieval case ${item.id} is missing expected evidence.`);
      }
    } else {
      if (!QUESTION_TYPES.includes(item.expected.questionType)) {
        errors.push(`Final QA case ${item.id} has invalid questionType.`);
      }
      if (!ANSWER_CORRECTNESS.includes(item.expected.answerCorrectness)) {
        errors.push(`Final QA case ${item.id} has invalid answerCorrectness.`);
      }
      if (!EVIDENCE_SUPPORT.includes(item.expected.evidenceSupport)) {
        errors.push(`Final QA case ${item.id} has invalid evidenceSupport.`);
      }
      if (!isNonEmptyString(item.expected.answer)) {
        errors.push(`Final QA case ${item.id} is missing expected answer.`);
      }
    }
  }

  const duplicateExcluded = finalSet.excludedCaseIds.filter((item, index, all) =>
    all.findIndex((other) => other.id === item.id) !== index,
  );
  if (duplicateExcluded.length > 0) {
    errors.push(`Duplicate excluded case id ${duplicateExcluded[0]?.id}.`);
  }

  const summary = summarizeFinalCases(finalSet.summary.draftCaseCount, finalSet.cases, finalSet.excludedCaseIds);
  if (JSON.stringify(summary) !== JSON.stringify(finalSet.summary)) {
    errors.push('Final blind-set summary does not match cases.');
  }
  if (finalSet.summary.finalCaseCount <= 0) {
    errors.push('Final blind set has no cases.');
  }
  return {
    ok: errors.length === 0,
    errors,
    summary: finalSet.summary,
  };
};

const escapeMarkdown = (value: string | null | undefined): string =>
  (value || '').replace(/\s+/g, ' ').trim() || '-';

export const renderFinalBlindSetMarkdown = (finalSet: FinalBlindSet): string => {
  const lines: string[] = [
    `# RAG User Blind Set ${finalSet.version}`,
    '',
    `Generated at: ${finalSet.generatedAt}`,
    `Label source: ${finalSet.labelSource}`,
    '',
    '## Summary',
    '',
    `- Final cases: ${finalSet.summary.finalCaseCount}`,
    `- Retrieval cases: ${finalSet.summary.retrievalCaseCount}`,
    `- Reader QA cases: ${finalSet.summary.readerQaCaseCount}`,
    `- Excluded draft cases: ${finalSet.summary.excludedCaseCount}`,
    `- Negative or boundary cases: ${finalSet.summary.negativeOrBoundaryCaseCount}`,
    '',
    '## Retrieval Labels',
    '',
    '| Case | Relevance | Evidence | Note |',
    '|---|---|---|---|',
  ];

  for (const item of finalSet.cases.filter((caseItem) => caseItem.type === 'retrieval')) {
    lines.push(
      `| ${item.id} | ${item.expected.relevance} | ${item.expected.chunkId} | ${escapeMarkdown(item.notes)} |`,
    );
  }

  lines.push('', '## Reader QA Labels', '', '| Case | Question Type | Correctness | Evidence Support | Note |', '|---|---|---|---|---|');

  for (const item of finalSet.cases.filter((caseItem) => caseItem.type === 'reader_qa')) {
    lines.push(
      `| ${item.id} | ${item.expected.questionType} | ${item.expected.answerCorrectness} | ${item.expected.evidenceSupport} | ${escapeMarkdown(item.notes)} |`,
    );
  }

  lines.push('', '## Excluded Cases', '', '| Case | Reason |', '|---|---|');
  for (const item of finalSet.excludedCaseIds) {
    lines.push(`| ${item.id} | ${escapeMarkdown(item.reason)} |`);
  }

  return `${lines.join('\n')}\n`;
};
