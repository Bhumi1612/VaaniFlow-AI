import type { EngineId, TranscriptEvent, TranscriptionEngine } from './types';

export interface SelfHostedEngineOptions {
  wsUrl?: string;
}

/**
 * Optional WebSocket client for a self-hosted WhisperLiveKit server:
 *   wlk --model base --backend faster-whisper --backend-policy localagreement --language auto
 */
export class SelfHostedEngine implements TranscriptionEngine {
  readonly id: EngineId = 'self-hosted';

  private ws: WebSocket | null = null;
  private listeners = new Set<(event: TranscriptEvent) => void>();
  private startTimeMs = 0;
  private closing = false;
  private committedCount = 0;

  constructor(private readonly options: SelfHostedEngineOptions = {}) {}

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
    const url = this.options.wsUrl?.trim() || 'ws://localhost:8000/asr';
    this.closing = false;
    this.committedCount = 0;
    this.startTimeMs = performance.now();
    this.emit({ type: 'status', status: 'connecting', detail: `Connecting to ${url}...` });

    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      this.ws = socket;
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.close();
          reject(
            new Error(
              `Timed out connecting to self-hosted WhisperLiveKit server at ${url}. Ensure it is running locally.`
            )
          );
        }
      }, 4500);

      socket.onopen = () => {
        clearTimeout(timer);
        settled = true;
        this.emit({ type: 'status', status: 'ready', detail: `Connected to ${url}` });
        resolve();
      };

      socket.onerror = () => {
        clearTimeout(timer);
        const msg = `Unable to reach self-hosted WhisperLiveKit endpoint (${url}).`;
        if (!settled) {
          settled = true;
          reject(new Error(msg));
        } else if (!this.closing) {
          this.emit({ type: 'error', message: msg, recoverable: false });
        }
      };

      socket.onclose = () => {
        clearTimeout(timer);
        if (!this.closing) {
          this.emit({
            type: 'error',
            message: 'Self-hosted ASR WebSocket disconnected.',
            recoverable: false,
          });
        }
        this.emit({ type: 'status', status: 'closed' });
      };

      socket.onmessage = (event) => {
        this.handleMessage(event.data);
      };
    });
  }

  private handleMessage(raw: unknown): void {
    if (typeof raw !== 'string') return;
    try {
      const data = JSON.parse(raw) as {
        lines?: Array<{ text?: string }>;
        buffer_transcription?: string;
        text?: string;
        is_final?: boolean;
      };
      const elapsedMs = Math.round(performance.now() - this.startTimeMs);

      if (Array.isArray(data.lines)) {
        if (data.lines.length > this.committedCount) {
          const newLines = data.lines
            .slice(this.committedCount)
            .map((l) => l.text?.trim() ?? '')
            .filter(Boolean);
          this.committedCount = data.lines.length;
          if (newLines.length > 0) {
            this.emit({ type: 'final', text: newLines.join(' '), timestampMs: elapsedMs });
          }
        }
        this.emit({
          type: 'partial',
          text: data.buffer_transcription ?? '',
          timestampMs: elapsedMs,
        });
        return;
      }

      if (typeof data.text === 'string') {
        this.emit({
          type: data.is_final ? 'final' : 'partial',
          text: data.text,
          timestampMs: elapsedMs,
        });
      }
    } catch {
      // Ignore malformed frames
    }
  }

  sendAudio(chunk: Int16Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.closing) return;
    this.ws.send(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength));
  }

  async stop(): Promise<void> {
    this.closing = true;
    await new Promise((r) => setTimeout(r, 350));
    this.dispose();
  }

  dispose(): void {
    this.closing = true;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close failure
      }
      this.ws = null;
    }
    this.emit({ type: 'status', status: 'closed' });
  }
}
