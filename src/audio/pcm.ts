import { TARGET_SAMPLE_RATE } from './resampler';

export const PCM_CHUNK_SAMPLES_100MS = 1_600; // 16,000 Hz * 0.1s = 1,600 samples = 3,200 bytes

const IS_LITTLE_ENDIAN = (() => {
  const buf = new ArrayBuffer(2);
  new DataView(buf).setInt16(0, 0x0102, true);
  return new Int16Array(buf)[0] === 0x0102;
})();

/**
 * Converts normalized Float32 [-1, 1] samples into signed 16-bit integer PCM.
 * Non-finite inputs (NaN/Infinity) are safely zeroed.
 */
export function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i];
    if (!Number.isFinite(raw)) {
      out[i] = 0;
      continue;
    }
    const clamped = Math.max(-1, Math.min(1, raw));
    const scaled = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    out[i] = scaled === 0 ? 0 : scaled;
  }
  return out;
}

/**
 * Encodes an Int16Array PCM buffer as little-endian Base64 for Gemini Live WebSocket transport.
 */
export function int16ToBase64(pcm: Int16Array): string {
  if (pcm.length === 0) return '';

  let bytes: Uint8Array;
  if (IS_LITTLE_ENDIAN) {
    bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  } else {
    bytes = new Uint8Array(pcm.length * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < pcm.length; i++) {
      view.setInt16(i * 2, pcm[i], true);
    }
  }

  const chunkSize = 0x4000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Decodes a Base64 little-endian PCM16 string back into an Int16Array.
 */
export function base64ToInt16(base64: string): Int16Array {
  if (!base64) return new Int16Array(0);
  const binary = atob(base64);
  if (binary.length % 2 !== 0) {
    throw new Error('Invalid PCM16 Base64 payload: expected even byte length');
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  if (IS_LITTLE_ENDIAN) {
    return new Int16Array(bytes.buffer);
  }

  const out = new Int16Array(bytes.length / 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < out.length; i++) {
    out[i] = view.getInt16(i * 2, true);
  }
  return out;
}

/**
 * Computes normalized RMS energy [0, 1] for Float32 or Int16 audio samples.
 */
export function computeRms(samples: Float32Array | Int16Array): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  const scale = samples instanceof Int16Array ? 32768 : 1;
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i];
    if (!Number.isFinite(raw)) continue;
    const v = raw / scale;
    sumSquares += v * v;
  }
  return Math.min(1, Math.sqrt(sumSquares / samples.length));
}

/**
 * Concatenates multiple Int16Array slices into a single contiguous Int16Array.
 */
export function concatInt16(chunks: readonly Int16Array[]): Int16Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
  }
  const out = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Fixed-size frame accumulator that emits exact 100ms (1,600-sample) Int16 PCM frames.
 */
export class PcmFrameBuffer {
  private buffer: Int16Array;
  private length = 0;

  constructor(private readonly frameSize = PCM_CHUNK_SAMPLES_100MS) {
    if (!Number.isInteger(frameSize) || frameSize <= 0) {
      throw new Error('Frame size must be a positive integer');
    }
    this.buffer = new Int16Array(frameSize * 4);
  }

  get pendingCount(): number {
    return this.length;
  }

  get bufferedDurationMs(): number {
    return Math.round((this.length / TARGET_SAMPLE_RATE) * 1000);
  }

  push(samples: Int16Array): Int16Array[] {
    if (samples.length === 0) {
      return [];
    }
    this.ensureCapacity(this.length + samples.length);
    this.buffer.set(samples, this.length);
    this.length += samples.length;

    const frames: Int16Array[] = [];
    let offset = 0;
    while (this.length - offset >= this.frameSize) {
      frames.push(this.buffer.slice(offset, offset + this.frameSize));
      offset += this.frameSize;
    }

    if (offset > 0) {
      const remaining = this.length - offset;
      this.buffer.copyWithin(0, offset, this.length);
      this.length = remaining;
    }

    return frames;
  }

  flush(): Int16Array | null {
    if (this.length === 0) {
      return null;
    }
    const tail = this.buffer.slice(0, this.length);
    this.length = 0;
    return tail;
  }

  reset(): void {
    this.length = 0;
  }

  private ensureCapacity(required: number): void {
    if (required <= this.buffer.length) return;
    let nextCap = this.buffer.length * 2;
    while (nextCap < required) {
      nextCap *= 2;
    }
    const grown = new Int16Array(nextCap);
    grown.set(this.buffer.subarray(0, this.length), 0);
    this.buffer = grown;
  }
}
