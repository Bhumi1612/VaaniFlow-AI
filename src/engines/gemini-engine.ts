import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import { computeRms, int16ToBase64 } from '../audio/pcm';
import type { EngineId, TranscriptEvent, TranscriptionEngine } from './types';

export interface EphemeralTokenResponse {
  token: string;
  model: string;
  expiresAt: string;
  maxSessionDurationMs?: number;
}

export interface GeminiLiveEngineOptions {
  demoCode?: string;
  customVocabulary?: string[];
  fetchToken?: (demoCode?: string) => Promise<EphemeralTokenResponse>;
}

interface ExtendedLiveServerContent {
  interimInputTranscription?: { text?: string };
  inputTranscription?: { text?: string; finished?: boolean };
  modelTurn?: { parts?: Array<{ text?: string }> };
  turnComplete?: boolean;
}

export class GeminiLiveEngine implements TranscriptionEngine {
  readonly id: EngineId = 'gemini';

  private session: Session | null = null;
  private listeners = new Set<(event: TranscriptEvent) => void>();
  private connected = false;
  private closing = false;
  private startTimeMs = 0;
  private firstAudioSentAtMs: number | null = null;
  private firstInterimRecorded = false;
  private pendingFinalResolvers: Array<() => void> = [];
  private lastEmittedFinal = '';

  constructor(private readonly options: GeminiLiveEngineOptions = {}) {}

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
    this.closing = false;
    this.connected = false;
    this.firstAudioSentAtMs = null;
    this.firstInterimRecorded = false;
    this.lastEmittedFinal = '';
    this.emit({ type: 'status', status: 'connecting', detail: 'Requesting temporary session credential...' });

    const tokenData = this.options.fetchToken
      ? await this.options.fetchToken(this.options.demoCode)
      : await requestLiveToken(this.options.demoCode);

    const ai = new GoogleGenAI({
      apiKey: tokenData.token,
      httpOptions: { apiVersion: 'v1alpha' },
    });

    const customVocab = (this.options.customVocabulary ?? [])
      .map((v) => v.trim())
      .filter(Boolean);

    const baseInstruction =
      'Transcribe spoken audio verbatim, preserving mixed Hindi (Devanagari) and English words exactly as spoken without translating between languages.';
    const systemInstruction =
      customVocab.length > 0
        ? `${baseInstruction} Prioritize exact spelling for these terms: ${customVocab.join(', ')}.`
        : baseInstruction;

    this.startTimeMs = performance.now();

    this.session = await ai.live.connect({
      model: tokenData.model,
      config: {
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: {},
        systemInstruction,
      },
      callbacks: {
        onopen: () => {
          this.connected = true;
          this.emit({
            type: 'status',
            status: 'ready',
            detail: `Connected to ${tokenData.model}`,
          });
        },
        onmessage: (message: LiveServerMessage) => {
          this.handleServerMessage(message);
        },
        onerror: (err: ErrorEvent) => {
          if (this.closing) return;
          const message = err.message || 'Gemini Live WebSocket error';
          this.emit({ type: 'error', message, recoverable: false });
        },
        onclose: (event: CloseEvent) => {
          this.connected = false;
          this.resolvePendingFinalWaiters();
          if (!this.closing) {
            const reason = event.reason ? `: ${event.reason}` : '';
            this.emit({
              type: 'error',
              message: `Live transcription connection closed unexpectedly (code ${event.code}${reason})`,
              recoverable: false,
            });
          }
          this.emit({ type: 'status', status: 'closed' });
        },
      },
    });
  }

  private handleServerMessage(message: LiveServerMessage): void {
    const content = message.serverContent as ExtendedLiveServerContent | undefined;
    if (!content) return;

    const elapsedMs = Math.max(0, Math.round(performance.now() - this.startTimeMs));

    if (content.interimInputTranscription?.text) {
      this.recordFirstInterimLatency();
      this.emit({
        type: 'partial',
        text: content.interimInputTranscription.text,
        timestampMs: elapsedMs,
      });
    }

    if (content.inputTranscription?.text) {
      const text = content.inputTranscription.text;
      if (content.inputTranscription.finished === false) {
        this.recordFirstInterimLatency();
        this.emit({
          type: 'partial',
          text,
          timestampMs: elapsedMs,
        });
      } else {
        this.emitFinalText(text, elapsedMs);
      }
    }

    if (content.turnComplete) {
      this.resolvePendingFinalWaiters();
    }
  }

  private emitFinalText(text: string, timestampMs: number): void {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized || normalized === this.lastEmittedFinal) {
      return;
    }
    this.lastEmittedFinal = normalized;
    this.emit({
      type: 'final',
      text: normalized,
      timestampMs,
    });
    this.emit({ type: 'partial', text: '', timestampMs });
    this.resolvePendingFinalWaiters();
  }

  private recordFirstInterimLatency(): void {
    if (!this.firstInterimRecorded && this.firstAudioSentAtMs !== null) {
      this.firstInterimRecorded = true;
      this.emit({
        type: 'metric',
        firstInterimMs: Math.round(performance.now() - this.firstAudioSentAtMs),
      });
    }
  }

  sendAudio(chunk: Int16Array): void {
    if (!this.session || !this.connected || this.closing) return;

    if (this.firstAudioSentAtMs === null && computeRms(chunk) > 0.008) {
      this.firstAudioSentAtMs = performance.now();
    }

    const base64PCM = int16ToBase64(chunk);
    this.session.sendRealtimeInput({
      audio: {
        data: base64PCM,
        mimeType: 'audio/pcm;rate=16000',
      },
    });
  }

  async stop(): Promise<void> {
    if (!this.session) return;
    this.closing = true;
    const stopAt = performance.now();

    try {
      if (this.connected) {
        this.session.sendRealtimeInput({ audioStreamEnd: true });
        // Wait briefly (bounded 1500ms) for any final utterance to flush before closing WebSocket
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1500);
          this.pendingFinalResolvers.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    } catch {
      // Ignore send errors if socket already closed
    }

    this.emit({
      type: 'metric',
      finalLatencyMs: Math.round(performance.now() - stopAt),
    });

    this.dispose();
  }

  dispose(): void {
    this.closing = true;
    this.connected = false;
    this.resolvePendingFinalWaiters();
    if (this.session) {
      try {
        this.session.close();
      } catch {
        // Ignore close errors
      }
      this.session = null;
    }
    this.emit({ type: 'status', status: 'closed' });
  }

  private resolvePendingFinalWaiters(): void {
    const waiters = this.pendingFinalResolvers.splice(0);
    for (const resolve of waiters) {
      resolve();
    }
  }
}

async function requestLiveToken(demoCode?: string): Promise<EphemeralTokenResponse> {
  const res = await fetch('/api/live-token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'same-origin',
    body: JSON.stringify(demoCode ? { demoCode } : {}),
  });

  if (!res.ok) {
    let message = `Failed to obtain live token (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: { message?: string } };
      if (payload?.error?.message) {
        message = payload.error.message;
      }
    } catch {
      // Keep default status message
    }
    throw new Error(message);
  }

  return (await res.json()) as EphemeralTokenResponse;
}
