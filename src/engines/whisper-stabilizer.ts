/**
 * Prefix stabilization for rolling-window Whisper inference (LocalAgreement-style).
 * Compares consecutive window hypotheses to commit only words confirmed across windows,
 * emitting remaining trailing words as interim preview.
 */

export interface StabilizationResult {
  confirmedWords: string[];
  interimText: string;
}

const TOKEN_SPLIT_RE = /\s+/;

export function normalizeTokenForAgreement(token: string): string {
  return token
    .toLowerCase()
    .replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
}

/**
 * Computes the longest matching word prefix between `previousHypothesis` and `currentHypothesis`.
 * Only commits words up to the agreement boundary so unstable trailing guesses remain interim.
 */
export function stabilizeWhisperHypothesis(
  previousHypothesis: string,
  currentHypothesis: string
): StabilizationResult {
  const currWords = currentHypothesis.trim().split(TOKEN_SPLIT_RE).filter(Boolean);
  if (currWords.length === 0) {
    return { confirmedWords: [], interimText: '' };
  }

  const prevWords = previousHypothesis.trim().split(TOKEN_SPLIT_RE).filter(Boolean);
  if (prevWords.length === 0) {
    return { confirmedWords: [], interimText: currWords.join(' ') };
  }

  let matchCount = 0;
  const maxLen = Math.min(prevWords.length, currWords.length);
  while (matchCount < maxLen) {
    const a = normalizeTokenForAgreement(prevWords[matchCount]);
    const b = normalizeTokenForAgreement(currWords[matchCount]);
    if (!a || a !== b) {
      break;
    }
    matchCount++;
  }

  // Keep at least the last word as interim unless full agreement is long enough
  const safeCommitCount = matchCount >= 2 ? matchCount - 1 : 0;

  return {
    confirmedWords: currWords.slice(0, safeCommitCount),
    interimText: currWords.slice(safeCommitCount).join(' '),
  };
}

/**
 * Filters known Whisper silence hallucinations (common artifacts on low-energy noise).
 */
export function isLikelySilenceHallucination(text: string): boolean {
  const normalized = text.trim().toLowerCase().replace(/[.!?।,]+$/g, '');
  if (!normalized) return true;
  const artifacts = new Set([
    'thank you',
    'thank you for watching',
    'thanks for watching',
    'you',
    'bye',
    'subtitles by',
    '[blank_audio]',
    '[silence]',
    '(silence)',
  ]);
  return artifacts.has(normalized);
}
