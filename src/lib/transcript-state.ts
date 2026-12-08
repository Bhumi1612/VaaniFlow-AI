export interface TranscriptSegment {
  id: string;
  text: string;
  timestampMs: number;
  endTimestampMs?: number;
}

export interface TranscriptBufferState {
  segments: TranscriptSegment[];
  finalizedText: string;
  interimText: string;
}

export function createEmptyTranscriptState(): TranscriptBufferState {
  return {
    segments: [],
    finalizedText: '',
    interimText: '',
  };
}

/**
 * Joins existing finalized text with a newly finalized utterance cleanly,
 * avoiding duplicate consecutive utterances and preserving mixed Hindi/English spacing.
 */
export function appendFinalSegment(
  state: TranscriptBufferState,
  rawText: string,
  timestampMs: number
): TranscriptBufferState {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return {
      ...state,
      interimText: '',
    };
  }

  // Prevent duplicate emission of the exact same trailing segment
  const lastSegment = state.segments[state.segments.length - 1];
  if (lastSegment && lastSegment.text === cleaned) {
    return {
      ...state,
      interimText: '',
    };
  }

  const nextSegment: TranscriptSegment = {
    id: `${timestampMs}-${state.segments.length + 1}`,
    text: cleaned,
    timestampMs,
  };

  const segments = [...state.segments, nextSegment];
  const finalizedText = segments.map((s) => s.text).join(' ');

  return {
    segments,
    finalizedText,
    interimText: '',
  };
}

/**
 * Replaces the transient interim preview text without mutating finalized segments.
 */
export function setInterimPreview(
  state: TranscriptBufferState,
  rawInterim: string
): TranscriptBufferState {
  const cleaned = rawInterim.replace(/\s+/g, ' ').trim();
  return {
    ...state,
    interimText: cleaned,
  };
}

export function formatDurationMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function exportTranscriptToTxt(params: {
  title: string;
  text: string;
  segments?: TranscriptSegment[];
}): string {
  const header = `${params.title}\n${'='.repeat(Math.min(60, Math.max(12, params.title.length)))}\n\n`;
  if (params.segments && params.segments.length > 0 && params.text === params.segments.map((s) => s.text).join(' ')) {
    const lines = params.segments.map(
      (seg) => `[${formatDurationMs(seg.timestampMs)}] ${seg.text}`
    );
    return `${header}${lines.join('\n')}\n`;
  }
  return `${header}${params.text.trim()}\n`;
}

export function exportSegmentsToSrt(segments: TranscriptSegment[]): string {
  if (segments.length === 0) return '';
  return segments
    .map((seg, idx) => {
      const start = seg.timestampMs;
      const next = segments[idx + 1]?.timestampMs;
      const estimatedEnd = Math.max(start + 1500, seg.endTimestampMs ?? (next ? next - 100 : start + 3500));
      return `${idx + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(estimatedEnd)}\n${seg.text}`;
    })
    .join('\n\n')
    .concat('\n');
}
