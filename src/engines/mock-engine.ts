import type { EngineId, TranscriptEvent, TranscriptionEngine } from './types';

export interface MockScriptStep {
  delayMs: number;
  event:
    | { type: 'partial'; text: string }
    | { type: 'final'; text: string; language?: string }
    | { type: 'error'; message: string; recoverable?: boolean };
}

const DEFAULT_SCRIPT: MockScriptStep[] = [
  { delayMs: 80, event: { type: 'partial', text: 'Actually कल हमारी' } },
  { delayMs: 180, event: { type: 'partial', text: 'Actually कल हमारी client meeting है' } },
  {
    delayMs: 280,
    event: {
      type: 'final',
      text: 'Actually कल हमारी client meeting है, और हमें presentation ready रखना है।',
    },
  },
];

/**
 * Deterministic mock transcription engine for unit/E2E testing without consuming live API quota.
 */
export class MockTranscriptionEngine implements TranscriptionEngine {
  readonly id: EngineId;
  private listeners = new Set<(event: TranscriptEvent) => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private startMs = 0;

  constructor(
    id: EngineId = 'gemini',
    private readonly script: MockScriptStep[] = DEFAULT_SCRIPT
  ) {
    this.id = id;
  }

  onEvent(callback: (event: TranscriptEvent) => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  private emit(event: TranscriptEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async connect(): Promise<void> {
    this.startMs = performance.now();
    this.emit({ type: 'status', status: 'ready', detail: 'Mock engine connected' });

    for (const step of this.script) {
      const t = setTimeout(() => {
        const timestampMs = Math.round(performance.now() - this.startMs);
        this.emit({ ...step.event, timestampMs } as TranscriptEvent);
      }, step.delayMs);
      this.timers.push(t);
    }
  }

  sendAudio(_chunk: Int16Array): void {
    // No-op in deterministic mock
  }

  async stop(): Promise<void> {
    this.dispose();
  }

  dispose(): void {
    for (const t of this.timers) {
      clearTimeout(t);
    }
    this.timers = [];
    this.emit({ type: 'status', status: 'closed' });
  }
}
