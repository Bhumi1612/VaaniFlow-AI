export interface ErrorRateBreakdown {
  substitutions: number;
  deletions: number;
  insertions: number;
  referenceLength: number;
  ratePercent: number;
}

/**
 * Normalizes Unicode (NFC), removes punctuation (including Devanagari danda `।`),
 * lowercases Latin characters, and collapses whitespace.
 */
export function normalizeForEvaluation(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[।.,!?;:'"()[\]{}\-_/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistanceBreakdown(refTokens: string[], hypTokens: string[]): ErrorRateBreakdown {
  const n = refTokens.length;
  const m = hypTokens.length;

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  // Op codes: 0 = match, 1 = sub, 2 = del, 3 = ins
  const op: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));

  for (let i = 1; i <= n; i++) {
    dp[i][0] = i;
    op[i][0] = 2;
  }
  for (let j = 1; j <= m; j++) {
    dp[0][j] = j;
    op[0][j] = 3;
  }

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (refTokens[i - 1] === hypTokens[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
        op[i][j] = 0;
      } else {
        const subCost = dp[i - 1][j - 1] + 1;
        const delCost = dp[i - 1][j] + 1;
        const insCost = dp[i][j - 1] + 1;

        if (subCost <= delCost && subCost <= insCost) {
          dp[i][j] = subCost;
          op[i][j] = 1;
        } else if (delCost <= insCost) {
          dp[i][j] = delCost;
          op[i][j] = 2;
        } else {
          dp[i][j] = insCost;
          op[i][j] = 3;
        }
      }
    }
  }

  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;
  let i = n;
  let j = m;

  while (i > 0 || j > 0) {
    const code = op[i][j];
    if (code === 0) {
      i--;
      j--;
    } else if (code === 1) {
      substitutions++;
      i--;
      j--;
    } else if (code === 2) {
      deletions++;
      i--;
    } else {
      insertions++;
      j--;
    }
  }

  const totalErrors = substitutions + deletions + insertions;
  const ratePercent = n === 0 ? (m === 0 ? 0 : 100) : Number(((totalErrors / n) * 100).toFixed(2));

  return {
    substitutions,
    deletions,
    insertions,
    referenceLength: n,
    ratePercent,
  };
}

export function computeWordErrorRate(reference: string, hypothesis: string): ErrorRateBreakdown {
  const refNorm = normalizeForEvaluation(reference);
  const hypNorm = normalizeForEvaluation(hypothesis);
  const refWords = refNorm ? refNorm.split(' ') : [];
  const hypWords = hypNorm ? hypNorm.split(' ') : [];
  return editDistanceBreakdown(refWords, hypWords);
}

export function computeCharacterErrorRate(reference: string, hypothesis: string): ErrorRateBreakdown {
  const refNorm = normalizeForEvaluation(reference).replace(/\s+/g, '');
  const hypNorm = normalizeForEvaluation(hypothesis).replace(/\s+/g, '');
  const refChars = Array.from(refNorm);
  const hypChars = Array.from(hypNorm);
  return editDistanceBreakdown(refChars, hypChars);
}

export function computeRealTimeFactor(processingMs: number, audioDurationMs: number): number {
  if (audioDurationMs <= 0) {
    throw new Error('Audio duration must be positive');
  }
  return Number((processingMs / audioDurationMs).toFixed(4));
}
