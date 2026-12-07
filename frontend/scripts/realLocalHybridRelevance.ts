export type RelevantTitleSpec = {
  title: string;
  relevance: number;
  reason: string;
};

export type RelevanceEvalCase = {
  id: string;
  expectedTitle: string;
  expectedDocId?: string;
  relatedTitles?: RelevantTitleSpec[];
};

export type ResolvedRelevantDoc = {
  docId: string;
  title: string;
  relevance: number;
  reason: string;
  isPrimary: boolean;
};

export type ResolvedRelevanceEvalCase<T extends RelevanceEvalCase> = T & {
  expectedDocId: string;
  relevantDocs: ResolvedRelevantDoc[];
  missingRelatedTitles: string[];
};

export const normalizeTitle = (value: string): string => value.replace(/\s+/g, ' ').trim();

const clampRelevance = (value: number): number => {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
};

const buildDocLookup = (docTitleById: Map<string, string>): Map<string, { docId: string; title: string }> => {
  const lookup = new Map<string, { docId: string; title: string }>();
  for (const [docId, title] of docTitleById.entries()) {
    lookup.set(normalizeTitle(title), { docId, title });
  }
  return lookup;
};

export const resolveRelevantEvalCases = <T extends RelevanceEvalCase>(
  cases: T[],
  docTitleById: Map<string, string>,
): {
  cases: Array<ResolvedRelevanceEvalCase<T>>;
  skippedCases: T[];
} => {
  const lookup = buildDocLookup(docTitleById);
  const matchedCases: Array<ResolvedRelevanceEvalCase<T>> = [];
  const skippedCases: T[] = [];

  for (const testCase of cases) {
    const explicitDocId = testCase.expectedDocId?.trim();
    const primary = explicitDocId
      ? { docId: explicitDocId, title: docTitleById.get(explicitDocId) || normalizeTitle(testCase.expectedTitle) }
      : lookup.get(normalizeTitle(testCase.expectedTitle));
    if (!primary) {
      skippedCases.push(testCase);
      continue;
    }

    const relevantByDocId = new Map<string, ResolvedRelevantDoc>();
    relevantByDocId.set(primary.docId, {
      docId: primary.docId,
      title: primary.title,
      relevance: 1,
      reason: 'primary expected title',
      isPrimary: true,
    });

    const missingRelatedTitles: string[] = [];
    for (const related of testCase.relatedTitles || []) {
      const matched = lookup.get(normalizeTitle(related.title));
      if (!matched) {
        missingRelatedTitles.push(related.title);
        continue;
      }
      const relevance = clampRelevance(related.relevance);
      if (relevance <= 0) {
        continue;
      }
      const previous = relevantByDocId.get(matched.docId);
      if (previous && previous.relevance >= relevance) {
        continue;
      }
      relevantByDocId.set(matched.docId, {
        docId: matched.docId,
        title: matched.title,
        relevance,
        reason: related.reason,
        isPrimary: matched.docId === primary.docId,
      });
    }

    matchedCases.push({
      ...testCase,
      expectedDocId: primary.docId,
      relevantDocs: [...relevantByDocId.values()].sort((left, right) => {
        if (right.relevance !== left.relevance) {
          return right.relevance - left.relevance;
        }
        if (left.isPrimary !== right.isPrimary) {
          return left.isPrimary ? -1 : 1;
        }
        return left.title.localeCompare(right.title);
      }),
      missingRelatedTitles,
    });
  }

  return {
    cases: matchedCases,
    skippedCases,
  };
};

export const relevanceForDocId = (relevantDocs: ResolvedRelevantDoc[], docId: string | null): number => {
  if (!docId) {
    return 0;
  }
  return relevantDocs.find((item) => item.docId === docId)?.relevance ?? 0;
};

export const bestRelevanceForDocIds = (relevantDocs: ResolvedRelevantDoc[], docIds: string[]): number =>
  docIds.reduce((best, docId) => Math.max(best, relevanceForDocId(relevantDocs, docId)), 0);

export const describeRelevance = (score: number): string => {
  if (score >= 1) {
    return 'primary';
  }
  if (score > 0) {
    return `near(${score.toFixed(2)})`;
  }
  return 'miss';
};
