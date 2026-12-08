export type EngineId = 'gemini' | 'whisper' | 'self-hosted';

export type EngineConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'ready'
  | 'loading-model'
  | 'reconnecting'
  | 'closed';

export type TranscriptEvent =
  | {
      type: 'status';
      status: EngineConnectionStatus;
      detail?: string;
      progress?: number;
    }
  | {
      type: 'partial';
      text: string;
      timestampMs: number;
    }
  | {
      type: 'final';
      text: string;
      timestampMs: number;
      language?: string;
    }
  | {
      type: 'metric';
      firstInterimMs?: number;
      finalLatencyMs?: number;
      rtf?: number;
      inferenceMs?: number;
    }
  | {
      type: 'error';
      message: string;
      recoverable?: boolean;
    };

export interface TranscriptionEngine {
  readonly id: EngineId;
  connect(): Promise<void>;
  sendAudio(chunk: Int16Array): void;
  stop(): Promise<void>;
  dispose(): void;
  onEvent(callback: (event: TranscriptEvent) => void): () => void;
}
