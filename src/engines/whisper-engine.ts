import type { EngineId, TranscriptEvent, TranscriptionEngine } from './types';

export interface LocalWhisperEngineOptions {
  modelId?: string;
}

export class LocalWhisperEngine implements TranscriptionEngine {
  readonly id: EngineId = 'whisper';

  private worker: Worker | null = null;
  private listeners = new Set<(event: TranscriptEvent) => void>();
  private startTimeMs = 0;
  private firstSpeechAtMs: number | null = null;
  private firstInterimEmitted = false;
  private flushResolver: (() => void) | null = null;

  constructor(private readonly options: LocalWhisperEngineOptions = {}) { }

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
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not supported in this browser.');
    }

    this.startTimeMs = performance.now();
    this.firstSpeechAtMs = null;
    this.firstInterimEmitted = false;

    this.worker = new Worker(new URL('../workers/whisper.worker.ts', import.meta.url), {
      type: 'module',
    });

    await new Promise<void>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Worker failed to initialize'));
        return;
      }

      let settled = false;
      const initTimeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.worker?.terminate();
          this.worker = null;
          reject(new Error('Local Whisper worker initialization timed out'));
        }
      }, 30000);

      this.worker.onerror = (err) => {
        const message = err.message || 'Local Whisper worker crashed';
        this.emit({ type: 'error', message, recoverable: false });
        if (!settled) {
          clearTimeout(initTimeout);
          settled = true;
          reject(new Error(message));
        }
      };

      this.worker.onmessage = (event: MessageEvent) => {
        const msg = event.data as Record<string, unknown>;
        if (!msg || typeof msg.type !== 'string') return;

        const elapsedMs = Math.round(performance.now() - this.startTimeMs);

        switch (msg.type) {
          case 'status':
            this.emit({
              type: 'status',
              status: 'loading-model',
              detail: typeof msg.detail === 'string' ? msg.detail : undefined,
              progress: typeof msg.progress === 'number' ? msg.progress : undefined,
            });
            break;
          case 'ready':
            this.emit({
              type: 'status',
              status: 'ready',
              detail:
                typeof msg.device === 'string'
                  ? `Local Whisper ready (${msg.device.toUpperCase()})`
                  : 'Local Whisper ready',
            });
            if (!settled) {
              settled = true;
              resolve();
            }
            break;
          case 'partial':
            if (!this.firstInterimEmitted && this.firstSpeechAtMs !== null) {
              this.firstInterimEmitted = true;
              this.emit({
                type: 'metric',
                firstInterimMs: Math.round(performance.now() - this.firstSpeechAtMs),
              });
            }
            this.emit({
              type: 'partial',
              text: String(msg.text ?? ''),
              timestampMs: elapsedMs,
            });
            break;
          case 'final':
            this.emit({
              type: 'final',
              text: String(msg.text ?? ''),
              timestampMs: elapsedMs,
            });
            break;
          case 'metric':
            this.emit({
              type: 'metric',
              inferenceMs: typeof msg.inferenceMs === 'number' ? msg.inferenceMs : undefined,
              rtf: typeof msg.rtf === 'number' ? msg.rtf : undefined,
            });
            break;
          case 'flushed':
            if (this.flushResolver) {
              this.flushResolver();
              this.flushResolver = null;
            }
            break;
          case 'error': {
            const message = String(msg.message ?? 'Whisper inference error');
            this.emit({
              type: 'error',
              message,
              recoverable: Boolean(msg.recoverable),
            });
            if (!settled && !msg.recoverable) {
              settled = true;
              reject(new Error(message));
            }
            break;
          }
        }
      };

      this.worker.postMessage({
        type: 'init',
        modelId: this.options.modelId ?? 'onnx-community/whisper-base',
      });
    });
  }

  sendAudio(chunk: Int16Array): void {
    if (!this.worker) return;
    if (this.firstSpeechAtMs === null) {
      this.firstSpeechAtMs = performance.now();
    }
    const copy = new Int16Array(chunk);
    this.worker.postMessage({ type: 'audio', chunk: copy }, [copy.buffer]);
  }

  async stop(): Promise<void> {
    if (!this.worker) return;
    const stopRequestedAt = performance.now();

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        this.flushResolver = null;
        resolve();
      }, 6000);

      this.flushResolver = () => {
        clearTimeout(timeout);
        this.emit({
          type: 'metric',
          finalLatencyMs: Math.round(performance.now() - stopRequestedAt),
        });
        resolve();
      };

      this.worker?.postMessage({ type: 'flush' });
    });

    this.dispose();
  }

  dispose(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'dispose' });
      } catch {
        // Ignore postMessage failure during shutdown
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.emit({ type: 'status', status: 'closed' });
  }
}
