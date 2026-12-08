export const PCM_CHUNK_SAMPLES_100MS = 1_600; // 16,000 Hz * 0.1s = 1,600 samples = 3,200 bytes

/**
 * Converts normalized Float32 [-1, 1] samples into signed 16-bit integer PCM (little-endian in memory).
 */
export function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  return out;
}

/**
 * Encodes an Int16Array PCM buffer as little-endian Base64 for Gemini Live WebSocket transport.
 */
export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const chunkSize = 0x8000;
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
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

/**
 * Computes normalized RMS energy [0, 1] for Float32 or Int16 audio samples.
 */
export function computeRms(samples: Float32Array | Int16Array): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  const scale = samples instanceof Int16Array ? 32768 : 1;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / scale;
    sumSquares += v * v;
  }
  return Math.min(1, Math.sqrt(sumSquares / samples.length));
}

/**
 * Fixed-size frame accumulator that emits exact 100ms (1,600-sample) Int16 PCM frames.
 */
export class PcmFrameBuffer {
  private buffer: Int16Array;
  private length = 0;

  constructor(private readonly frameSize = PCM_CHUNK_SAMPLES_100MS) {
    if (frameSize <= 0) {
      throw new Error('Frame size must be positive');
    }
    this.buffer = new Int16Array(frameSize * 4);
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
