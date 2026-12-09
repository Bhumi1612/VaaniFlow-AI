
import { describe, expect, it } from 'vitest';

import {
  appendFinalSegment,
  createEmptyTranscriptState,
  exportSegmentsToSrt,
  exportTranscriptToTxt,
  formatDurationMs,
  formatSrtTimestamp,
  setInterimPreview,
} from '@/lib/transcript-state';

import {
  INITIAL_RECORDING_MACHINE_STATE,
  transitionRecordingState,
} from '@/lib/recording-machine';

import {
  isLikelySilenceHallucination,
  stabilizeWhisperHypothesis,
} from '@/engines/whisper-stabilizer';

import {
  computeCharacterErrorRate,
  computeRealTimeFactor,
  computeWordErrorRate,
} from '../../benchmarks/metrics';

describe('Transcript interim/final state and duplicate prevention', () => {
  it('replaces interim preview without corrupting finalized segments', () => {
    let state = createEmptyTranscriptState();

    state = setInterimPreview(state, 'कल हमारी');
    expect(state.interimText).toBe('कल हमारी');
    expect(state.finalizedText).toBe('');

    state = setInterimPreview(state, 'कल हमारी client meeting');
    expect(state.interimText).toBe('कल हमारी client meeting');
    expect(state.segments).toHaveLength(0);

    state = appendFinalSegment(state, 'कल हमारी client meeting है।', 4000);

    expect(state.interimText).toBe('');
    expect(state.finalizedText).toBe('कल हमारी client meeting है।');
    expect(state.segments).toHaveLength(1);
  });

  it('prevents consecutive duplicate finalized utterances', () => {
    let state = createEmptyTranscriptState();

    state = appendFinalSegment(state, 'Please check deployment status।', 1000);
    state = appendFinalSegment(state, '  Please   check deployment status। ', 1500);

    expect(state.segments).toHaveLength(1);

    state = appendFinalSegment(state, 'सब tests pass हो गए।', 3500);

    expect(state.segments).toHaveLength(2);
    expect(state.finalizedText).toBe(
      'Please check deployment status। सब tests pass हो गए।'
    );
  });

  it('exports timestamped TXT and SRT formats', () => {
    let state = createEmptyTranscriptState();

    state = appendFinalSegment(state, 'Hello team', 1000);
    state = appendFinalSegment(state, 'आज demo है।', 4500);

    const txt = exportTranscriptToTxt({
      title: 'Standup',
      text: state.finalizedText,
      segments: state.segments,
    });

    expect(txt).toContain('[00:01] Hello team');
    expect(txt).toContain('[00:04] आज demo है।');

    const srt = exportSegmentsToSrt(state.segments);

    expect(srt).toContain('00:00:01,000 --> 00:00:04,400');
    expect(srt).toContain('आज demo है।');
  });
});

describe('Transcript edge cases', () => {
  it('clears interim text when an empty final transcript arrives', () => {
    const state = setInterimPreview(
      createEmptyTranscriptState(),
      'Temporary text'
    );

    const result = appendFinalSegment(state, '   ', 1000);

    expect(result.interimText).toBe('');
    expect(result.segments).toHaveLength(0);
    expect(result.finalizedText).toBe('');
  });

  it('normalizes extra spaces in finalized transcripts', () => {
    const result = appendFinalSegment(
      createEmptyTranscriptState(),
      '  Hello    how   are you?  ',
      1000
    );

    expect(result.segments[0].text).toBe('Hello how are you?');
    expect(result.finalizedText).toBe('Hello how are you?');
  });

  it('does not add the same consecutive transcript twice', () => {
    let state = createEmptyTranscriptState();

    state = appendFinalSegment(state, 'Hello world', 1000);
    state = appendFinalSegment(state, 'Hello world', 2000);

    expect(state.segments).toHaveLength(1);
    expect(state.finalizedText).toBe('Hello world');
  });

  it('formats negative duration as zero', () => {
    expect(formatDurationMs(-500)).toBe('00:00');
    expect(formatSrtTimestamp(-500)).toBe('00:00:00,000');
  });

  it('returns an empty SRT when there are no segments', () => {
    expect(exportSegmentsToSrt([])).toBe('');
  });
});

describe('Recording state machine', () => {
  it('follows valid lifecycle transitions and handles connection drop gracefully', () => {
    let state = INITIAL_RECORDING_MACHINE_STATE;

    state = transitionRecordingState(state, { type: 'START' });
    expect(state.status).toBe('connecting');

    state = transitionRecordingState(state, { type: 'CONNECTED' });
    expect(state.status).toBe('recording');

    state = transitionRecordingState(state, {
      type: 'CONNECTION_LOST',
      message: 'WebSocket dropped',
    });

    expect(state.status).toBe('interrupted');
    expect(state.errorMessage).toBe('WebSocket dropped');

    const unchanged = transitionRecordingState(state, { type: 'STOP' });
    expect(unchanged.status).toBe('interrupted');

    state = transitionRecordingState(state, { type: 'RESET' });

    expect(state.status).toBe('idle');
    expect(state.errorMessage).toBeNull();
  });
});

describe('Whisper hypothesis stabilizer and silence filter', () => {
  it('commits matching prefix across consecutive hypotheses and leaves trailing words interim', () => {
    const result = stabilizeWhisperHypothesis(
      'Actually कल हमारी client meeting',
      'Actually कल हमारी client meeting है'
    );

    expect(result.confirmedWords).toEqual([
      'Actually',
      'कल',
      'हमारी',
      'client',
    ]);
    expect(result.interimText).toBe('meeting है');
  });

  it('flags common Whisper silence hallucinations', () => {
    expect(isLikelySilenceHallucination('Thank you for watching.')).toBe(true);
    expect(isLikelySilenceHallucination('[BLANK_AUDIO]')).toBe(true);
    expect(isLikelySilenceHallucination('आज meeting 3 बजे है।')).toBe(false);
  });
});

describe('Benchmark metrics (WER, CER, RTF)', () => {
  it('calculates exact WER, CER, and RTF', () => {
    const wer = computeWordErrorRate(
      'Actually कल हमारी client meeting है।',
      'Actually कल हमारी client call है'
    );

    expect(wer.substitutions).toBe(1);
    expect(wer.deletions).toBe(0);
    expect(wer.insertions).toBe(0);
    expect(wer.referenceLength).toBe(6);
    expect(wer.ratePercent).toBeCloseTo(16.67, 2);

    const cer = computeCharacterErrorRate('test', 'text');

    expect(cer.ratePercent).toBe(25);
    expect(computeRealTimeFactor(800, 2000)).toBe(0.4);
  });
});
