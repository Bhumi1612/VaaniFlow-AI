import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { computeRms } from '../audio/pcm';
import {
  isLikelySilenceHallucination,
  stabilizeWhisperHypothesis,
} from '../engines/whisper-stabilizer';

const SAMPLE_RATE = 16_000;
const CADENCE_SAMPLES = SAMPLE_RATE * 3; // Run inference every 3s of new audio
const MAX_WINDOW_SAMPLES = SAMPLE_RATE * 8; // 8s rolling context window (~50% overlap across 3-4s advances)
const SILENCE_RMS_THRESHOLD = 0.006;

type WorkerInboundMessage =
  | { type: 'init'; modelId?: string }
  | { type: 'audio'; chunk: Int16Array }
  | { type: 'flush' }
  | { type: 'dispose' };

let recognizer: AutomaticSpeechRecognitionPipeline | null = null;
let audioBuffer = new Float32Array(0);
let samplesSinceLastInference = 0;
let isInferring = false;
let pendingFlush = false;
let previousHypothesis = '';
let committedWordsTotal: string[] = [];
let disposed = false;

function post(msg: unknown): void {
  self.postMessage(msg);
}

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fallback to WASM when WebGPU is unavailable
  }
  return 'wasm';
}

async function initModel(modelId = 'onnx-community/whisper-base'): Promise<void> {
  if (recognizer) {
    post({ type: 'ready' });
    return;
  }

  const device = await detectDevice();
  post({
    type: 'status',
    status: 'loading-model',
    detail: `Loading ${modelId} (${device.toUpperCase()})...`,
    progress: 0,
  });

  const loader = await pipeline('automatic-speech-recognition', modelId, {
    device,
    dtype: device === 'webgpu' ? 'fp32' : 'q8',
    progress_callback: (info: { progress?: number; status?: string }) => {
      if (typeof info?.progress === 'number') {
        post({
          type: 'status',
          status: 'loading-model',
          detail: `Downloading ${modelId} (${device.toUpperCase()})`,
          progress: Math.round(info.progress),
        });
      }
    },
  });

  if (disposed) return;
  recognizer = loader as AutomaticSpeechRecognitionPipeline;
  post({ type: 'ready', device });
}

function appendSamples(int16Chunk: Int16Array): void {
  const incoming = new Float32Array(int16Chunk.length);
  for (let i = 0; i < int16Chunk.length; i++) {
    incoming[i] = int16Chunk[i] / 32768;
  }

  const merged = new Float32Array(audioBuffer.length + incoming.length);
  merged.set(audioBuffer, 0);
  merged.set(incoming, audioBuffer.length);

  // Keep rolling buffer bounded to avoid unbounded memory growth
  if (merged.length > MAX_WINDOW_SAMPLES * 2) {
    audioBuffer = merged.slice(merged.length - MAX_WINDOW_SAMPLES);
  } else {
    audioBuffer = merged;
  }

  samplesSinceLastInference += incoming.length;
}

async function runInference(isFinalFlush: boolean): Promise<void> {
  if (!recognizer || isInferring || disposed) {
    if (isFinalFlush) pendingFlush = true;
    return;
  }

  if (audioBuffer.length < SAMPLE_RATE * 0.4) {
    if (isFinalFlush) {
      flushRemainingHypothesis();
      post({ type: 'flushed' });
    }
    return;
  }

  const windowSlice =
    audioBuffer.length > MAX_WINDOW_SAMPLES
      ? audioBuffer.slice(audioBuffer.length - MAX_WINDOW_SAMPLES)
      : audioBuffer;

  const rms = computeRms(windowSlice);
  if (rms < SILENCE_RMS_THRESHOLD && !isFinalFlush) {
    samplesSinceLastInference = 0;
    return;
  }

  isInferring = true;
  samplesSinceLastInference = 0;
  const startedAt = performance.now();

  try {
    const result = await recognizer(windowSlice, {
      chunk_length_s: 15,
      stride_length_s: 3,
      return_timestamps: false,
    });

    const elapsedMs = performance.now() - startedAt;
    const audioDurationMs = (windowSlice.length / SAMPLE_RATE) * 1000;
    const rtf = audioDurationMs > 0 ? elapsedMs / audioDurationMs : 0;

    const rawText = Array.isArray(result)
      ? result.map((r) => r.text ?? '').join(' ')
      : ((result as { text?: string })?.text ?? '');

    const cleaned = rawText.replace(/\s+/g, ' ').trim();

    post({
      type: 'metric',
      inferenceMs: Math.round(elapsedMs),
      rtf: Number(rtf.toFixed(3)),
    });

    if (cleaned && !isLikelySilenceHallucination(cleaned)) {
      if (isFinalFlush) {
        const finalWords = cleaned.split(/\s+/).filter(Boolean);
        const delta = computeDeltaWords(committedWordsTotal, finalWords);
        if (delta.length > 0) {
          post({ type: 'final', text: delta.join(' ') });
          committedWordsTotal = [...committedWordsTotal, ...delta];
        }
        previousHypothesis = '';
      } else {
        const stabilized = stabilizeWhisperHypothesis(previousHypothesis, cleaned);
        previousHypothesis = cleaned;

        if (stabilized.confirmedWords.length > 0) {
          const delta = computeDeltaWords(committedWordsTotal, stabilized.confirmedWords);
          if (delta.length > 0) {
            post({ type: 'final', text: delta.join(' ') });
            committedWordsTotal = [...committedWordsTotal, ...delta];
          }
          // Trim confirmed audio portion while retaining 50% context window overlap
          const keepSamples = Math.min(audioBuffer.length, Math.floor(MAX_WINDOW_SAMPLES / 2));
          audioBuffer = audioBuffer.slice(audioBuffer.length - keepSamples);
        }

        post({ type: 'partial', text: stabilized.interimText });
      }
    } else if (isFinalFlush) {
      flushRemainingHypothesis();
    }
  } catch (err) {
    post({
      type: 'error',
      message: err instanceof Error ? err.message : 'Whisper inference failed',
      recoverable: true,
    });
  } finally {
    isInferring = false;
    if (isFinalFlush) {
      audioBuffer = new Float32Array(0);
      committedWordsTotal = [];
      previousHypothesis = '';
      post({ type: 'flushed' });
    } else if (pendingFlush) {
      pendingFlush = false;
      void runInference(true);
    } else if (samplesSinceLastInference >= CADENCE_SAMPLES) {
      void runInference(false);
    }
  }
}

function flushRemainingHypothesis(): void {
  if (!previousHypothesis) return;
  const words = previousHypothesis.split(/\s+/).filter(Boolean);
  const delta = computeDeltaWords(committedWordsTotal, words);
  if (delta.length > 0) {
    post({ type: 'final', text: delta.join(' ') });
  }
  previousHypothesis = '';
  committedWordsTotal = [];
}

function computeDeltaWords(committed: string[], nextPrefix: string[]): string[] {
  if (committed.length === 0) return nextPrefix;
  // Find overlap between suffix of committed and prefix of nextPrefix
  const maxOverlap = Math.min(committed.length, nextPrefix.length);
  for (let overlap = maxOverlap; overlap > 0; overlap--) {
    let matched = true;
    for (let i = 0; i < overlap; i++) {
      const a = committed[committed.length - overlap + i].toLowerCase();
      const b = nextPrefix[i].toLowerCase();
      if (a !== b) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return nextPrefix.slice(overlap);
    }
  }
  return nextPrefix;
}

self.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;
  if (!msg) return;

  switch (msg.type) {
    case 'init':
      disposed = false;
      audioBuffer = new Float32Array(0);
      samplesSinceLastInference = 0;
      previousHypothesis = '';
      committedWordsTotal = [];
      void initModel(msg.modelId).catch((err) => {
        post({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to load Whisper model',
          recoverable: false,
        });
      });
      break;
    case 'audio':
      appendSamples(msg.chunk);
      if (samplesSinceLastInference >= CADENCE_SAMPLES && !isInferring) {
        void runInference(false);
      }
      break;
    case 'flush':
      void runInference(true);
      break;
    case 'dispose':
      disposed = true;
      audioBuffer = new Float32Array(0);
      break;
  }
};
