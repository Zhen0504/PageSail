const PUNCTUATION_REGEX = /[\u3000\s，。！？；：“”‘’（）【】《》,.!?;:()[\]{}<>"'`~|\\/_+-]+/g;
const CJK_REGEX = /[\u3400-\u9fff]/;
const LATIN_OR_NUMBER_REGEX = /^[a-z0-9]+$/;

export const normalizeLocalRagText = (value: string): string =>
  value
    .toLowerCase()
    .replace(PUNCTUATION_REGEX, ' ')
    .trim();

const uniqueTerms = (terms: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const term of terms) {
    if (!term || seen.has(term)) {
      continue;
    }
    seen.add(term);
    result.push(term);
  }
  return result;
};

export const extractLocalRagTerms = (value: string): string[] => {
  const normalized = normalizeLocalRagText(value);
  if (!normalized) {
    return [];
  }

  const terms: string[] = [];
  for (const token of normalized.split(/\s+/).filter(Boolean)) {
    if (token.length >= 2) {
      terms.push(token);
    }

    if (CJK_REGEX.test(token)) {
      for (let index = 0; index < token.length - 1; index += 1) {
        const bigram = token.slice(index, index + 2);
        if (CJK_REGEX.test(bigram[0] || '') && CJK_REGEX.test(bigram[1] || '')) {
          terms.push(bigram);
        }
      }
      continue;
    }

    if (LATIN_OR_NUMBER_REGEX.test(token)) {
      continue;
    }
  }

  return uniqueTerms(terms);
};
