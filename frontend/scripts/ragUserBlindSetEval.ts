import type {
  FinalBlindSet,
  FinalBlindSetCase,
  FinalReaderQaBlindSetCase,
  FinalRetrievalBlindSetCase,
} from './ragUserBlindSetV1';

export type RetrievalEvalResult = {
  caseId: string;
  relevance: FinalRetrievalBlindSetCase['expected']['relevance'];
  expectedChunkId: string;
  expectedDocId: string;
  expectedEvidenceRank: number | null;
  observedEvidenceRank: number | null;
  evidenceHit: boolean;
  top1Hit: boolean;
  negativeFalsePositive: boolean;
  strictPass: boolean;
  reason: string;
};

export type ReaderQaEvalResult = {
  caseId: string;
  questionType: FinalReaderQaBlindSetCase['expected']['questionType'];
  answerCorrectness: FinalReaderQaBlindSetCase['expected']['answerCorrectness'];
  evidenceSupport: FinalReaderQaBlindSetCase['expected']['evidenceSupport'];
  answerAcceptable: boolean;
  evidenceAcceptable: boolean;
  strictPass: boolean;
  reason: string;
};

export type BlindSetEvalReport = {
  generatedAt: string;
  sourceBlindSetVersion: FinalBlindSet['version'];
  sourceGeneratedAt: string;
  summary: {
    totalCases: number;
    strictPassCount: number;
    strictPassRate: number;
    retrieval: {
      total: number;
      positiveCases: number;
      negativeCases: number;
      evidenceHitCount: number;
      evidenceHitRate: number;
      top1HitCount: number;
      top1HitRate: number;
      negativeFalsePositiveCount: number;
      strictPassCount: number;
      strictPassRate: number;
    };
    readerQa: {
      total: number;
      answerAcceptableCount: number;
      answerAcceptableRate: number;
      evidenceAcceptableCount: number;
      evidenceAcceptableRate: number;
      strictPassCount: number;
      strictPassRate: number;
    };
  };
  retrievalResults: RetrievalEvalResult[];
  readerQaResults: ReaderQaEvalResult[];
  failures: Array<{
    caseId: string;
    type: FinalBlindSetCase['type'];
    reason: string;
  }>;
};

const pct = (count: number, total: number): number => (total > 0 ? Number((count / total).toFixed(4)) : 0);

const isPositiveRetrieval = (item: FinalRetrievalBlindSetCase): boolean =>
  item.expected.relevance === 'relevant' || item.expected.relevance === 'partial';

const matchesExpectedEvidence = (
  item: FinalRetrievalBlindSetCase,
  candidate: FinalRetrievalBlindSetCase['candidates'][number],
): boolean => {
  if (item.expected.chunkId !== 'none') {
    return candidate.chunkId === item.expected.chunkId;
  }
  return item.expected.docId !== 'none' && candidate.docId === item.expected.docId;
};

const evaluateRetrievalCase = (item: FinalRetrievalBlindSetCase): RetrievalEvalResult => {
  const positive = isPositiveRetrieval(item);
  const observedIndex = item.candidates.findIndex((candidate) => matchesExpectedEvidence(item, candidate));
  const observedEvidenceRank = observedIndex >= 0 ? observedIndex + 1 : null;
  const evidenceHit = observedEvidenceRank !== null;
  const top1Hit = observedEvidenceRank === 1;
  const negativeFalsePositive = !positive && item.candidates.length > 0;
  const strictPass = positive ? evidenceHit : !negativeFalsePositive;
  const reason = positive
    ? evidenceHit
      ? top1Hit
        ? 'Expected evidence appears at rank 1.'
        : `Expected evidence appears at rank ${observedEvidenceRank}.`
      : 'Expected evidence is missing from candidates.'
    : negativeFalsePositive
      ? 'Negative retrieval case still produced at least one candidate.'
      : 'Negative retrieval case produced no candidates.';
  return {
    caseId: item.id,
    relevance: item.expected.relevance,
    expectedChunkId: item.expected.chunkId,
    expectedDocId: item.expected.docId,
    expectedEvidenceRank: item.expected.evidenceRank,
    observedEvidenceRank,
    evidenceHit,
    top1Hit,
    negativeFalsePositive,
    strictPass,
    reason,
  };
};

const evaluateReaderQaCase = (item: FinalReaderQaBlindSetCase): ReaderQaEvalResult => {
  const answerAcceptable =
    item.expected.answerCorrectness === 'correct' || item.expected.answerCorrectness === 'refused_correctly';
  const evidenceAcceptable =
    item.expected.evidenceSupport === 'fully_supported' || item.expected.evidenceSupport === 'not_applicable';
  const strictPass = answerAcceptable && evidenceAcceptable;
  const reason = strictPass
    ? 'Answer correctness and evidence support meet strict criteria.'
    : `answer=${item.expected.answerCorrectness}, evidence=${item.expected.evidenceSupport}`;
  return {
    caseId: item.id,
    questionType: item.expected.questionType,
    answerCorrectness: item.expected.answerCorrectness,
    evidenceSupport: item.expected.evidenceSupport,
    answerAcceptable,
    evidenceAcceptable,
    strictPass,
    reason,
  };
};

export const evaluateBlindSetV1 = (
  finalSet: FinalBlindSet,
  generatedAt = new Date().toISOString(),
): BlindSetEvalReport => {
  const retrievalResults = finalSet.cases
    .filter((item): item is FinalRetrievalBlindSetCase => item.type === 'retrieval')
    .map(evaluateRetrievalCase);
  const readerQaResults = finalSet.cases
    .filter((item): item is FinalReaderQaBlindSetCase => item.type === 'reader_qa')
    .map(evaluateReaderQaCase);
  const positiveRetrievalResults = retrievalResults.filter(
    (item) => item.relevance === 'relevant' || item.relevance === 'partial',
  );
  const evidenceHitCount = positiveRetrievalResults.filter((item) => item.evidenceHit).length;
  const top1HitCount = positiveRetrievalResults.filter((item) => item.top1Hit).length;
  const positiveRetrievalCount = positiveRetrievalResults.length;
  const retrievalStrictPass = retrievalResults.filter((item) => item.strictPass).length;
  const readerQaStrictPass = readerQaResults.filter((item) => item.strictPass).length;
  const totalCases = finalSet.cases.length;
  const strictPassCount = retrievalStrictPass + readerQaStrictPass;
  return {
    generatedAt,
    sourceBlindSetVersion: finalSet.version,
    sourceGeneratedAt: finalSet.generatedAt,
    summary: {
      totalCases,
      strictPassCount,
      strictPassRate: pct(strictPassCount, totalCases),
      retrieval: {
        total: retrievalResults.length,
        positiveCases: positiveRetrievalCount,
        negativeCases: retrievalResults.length - positiveRetrievalCount,
        evidenceHitCount,
        evidenceHitRate: pct(evidenceHitCount, positiveRetrievalCount),
        top1HitCount,
        top1HitRate: pct(top1HitCount, positiveRetrievalCount),
        negativeFalsePositiveCount: retrievalResults.filter((item) => item.negativeFalsePositive).length,
        strictPassCount: retrievalStrictPass,
        strictPassRate: pct(retrievalStrictPass, retrievalResults.length),
      },
      readerQa: {
        total: readerQaResults.length,
        answerAcceptableCount: readerQaResults.filter((item) => item.answerAcceptable).length,
        answerAcceptableRate: pct(
          readerQaResults.filter((item) => item.answerAcceptable).length,
          readerQaResults.length,
        ),
        evidenceAcceptableCount: readerQaResults.filter((item) => item.evidenceAcceptable).length,
        evidenceAcceptableRate: pct(
          readerQaResults.filter((item) => item.evidenceAcceptable).length,
          readerQaResults.length,
        ),
        strictPassCount: readerQaStrictPass,
        strictPassRate: pct(readerQaStrictPass, readerQaResults.length),
      },
    },
    retrievalResults,
    readerQaResults,
    failures: [
      ...retrievalResults
        .filter((item) => !item.strictPass)
        .map((item) => ({ caseId: item.caseId, type: 'retrieval' as const, reason: item.reason })),
      ...readerQaResults
        .filter((item) => !item.strictPass)
        .map((item) => ({ caseId: item.caseId, type: 'reader_qa' as const, reason: item.reason })),
    ],
  };
};

const percentText = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

export const renderBlindSetEvalMarkdown = (report: BlindSetEvalReport): string => {
  const lines: string[] = [
    `# RAG User Blind Set ${report.sourceBlindSetVersion} Eval`,
    '',
    `Generated at: ${report.generatedAt}`,
    `Source blind set: ${report.sourceBlindSetVersion} (${report.sourceGeneratedAt})`,
    '',
    '## Summary',
    '',
    `- Strict pass: ${report.summary.strictPassCount}/${report.summary.totalCases} (${percentText(report.summary.strictPassRate)})`,
    `- Retrieval strict pass: ${report.summary.retrieval.strictPassCount}/${report.summary.retrieval.total} (${percentText(report.summary.retrieval.strictPassRate)})`,
    `- Retrieval evidence hit: ${report.summary.retrieval.evidenceHitCount}/${report.summary.retrieval.positiveCases} (${percentText(report.summary.retrieval.evidenceHitRate)})`,
    `- Retrieval top1 hit: ${report.summary.retrieval.top1HitCount}/${report.summary.retrieval.positiveCases} (${percentText(report.summary.retrieval.top1HitRate)})`,
    `- Retrieval negative false positives: ${report.summary.retrieval.negativeFalsePositiveCount}/${report.summary.retrieval.negativeCases}`,
    `- QA strict pass: ${report.summary.readerQa.strictPassCount}/${report.summary.readerQa.total} (${percentText(report.summary.readerQa.strictPassRate)})`,
    `- QA answer acceptable: ${report.summary.readerQa.answerAcceptableCount}/${report.summary.readerQa.total} (${percentText(report.summary.readerQa.answerAcceptableRate)})`,
    `- QA evidence acceptable: ${report.summary.readerQa.evidenceAcceptableCount}/${report.summary.readerQa.total} (${percentText(report.summary.readerQa.evidenceAcceptableRate)})`,
    '',
    '## Failures',
    '',
    '| Case | Type | Reason |',
    '|---|---|---|',
  ];

  if (report.failures.length === 0) {
    lines.push('| - | - | - |');
  } else {
    for (const item of report.failures) {
      lines.push(`| ${item.caseId} | ${item.type} | ${item.reason} |`);
    }
  }

  lines.push('', '## Retrieval Cases', '', '| Case | Relevance | Evidence Rank | Strict Pass | Reason |', '|---|---|---:|---:|---|');
  for (const item of report.retrievalResults) {
    lines.push(
      `| ${item.caseId} | ${item.relevance} | ${item.observedEvidenceRank ?? '-'} | ${item.strictPass ? 'yes' : 'no'} | ${item.reason} |`,
    );
  }

  lines.push('', '## Reader QA Cases', '', '| Case | Question Type | Correctness | Evidence | Strict Pass | Reason |', '|---|---|---|---|---:|---|');
  for (const item of report.readerQaResults) {
    lines.push(
      `| ${item.caseId} | ${item.questionType} | ${item.answerCorrectness} | ${item.evidenceSupport} | ${item.strictPass ? 'yes' : 'no'} | ${item.reason} |`,
    );
  }

  return `${lines.join('\n')}\n`;
};
