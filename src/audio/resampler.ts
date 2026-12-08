export const TARGET_SAMPLE_RATE = 16_000;

/**
 * Resamples a Float32 mono audio buffer from `inputRate` to `targetRate` (default 16 kHz).
 * Uses anti-aliased block averaging when downsampling and linear interpolation when upsampling.
 */
export function resampleLinear(
  input: Float32Array,
  inputRate: number,
  targetRate = TARGET_SAMPLE_RATE
): Float32Array {
  if (input.length === 0) {
    return new Float32Array(0);
  }
  if (inputRate <= 0 || targetRate <= 0) {
    throw new Error('Sample rates must be positive numbers');
  }
  if (inputRate === targetRate) {
    return new Float32Array(input);
  }

  const ratio = inputRate / targetRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);

  if (ratio > 1) {
    // Downsampling: average samples inside each destination window to reduce aliasing
    for (let i = 0; i < outputLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      if (end <= start) {
        output[i] = input[Math.min(start, input.length - 1)];
      } else {
        let sum = 0;
        for (let j = start; j < end; j++) {
          sum += input[j];
        }
        output[i] = sum / (end - start);
      }
    }
  } else {
    // Upsampling: linear interpolation
    for (let i = 0; i < outputLength; i++) {
      const srcPos = i * ratio;
      const idx = Math.floor(srcPos);
      const frac = srcPos - idx;
      const s0 = input[Math.min(idx, input.length - 1)];
      const s1 = input[Math.min(idx + 1, input.length - 1)];
      output[i] = s0 + (s1 - s0) * frac;
    }
  }

  return output;
}

/**
 * Stateful streaming resampler that preserves fractional sample phase across
 * consecutive AudioWorklet blocks (e.g. 128-sample blocks at 48 kHz or 44.1 kHz).
 */
export class StreamingResampler {
  private readonly ratio: number;
  private carry: Float32Array = new Float32Array(0);
  private readOffset = 0;

  constructor(
    public readonly inputRate: number,
    public readonly targetRate = TARGET_SAMPLE_RATE
  ) {
    if (inputRate <= 0 || targetRate <= 0) {
      throw new Error('Sample rates must be positive numbers');
    }
    this.ratio = inputRate / targetRate;
  }

  process(chunk: Float32Array): Float32Array {
    if (chunk.length === 0) {
      return new Float32Array(0);
    }
    if (this.inputRate === this.targetRate) {
      return new Float32Array(chunk);
    }

    const combined = new Float32Array(this.carry.length + chunk.length);
    combined.set(this.carry, 0);
    combined.set(chunk, this.carry.length);

    const estimatedOut = Math.max(
      0,
      Math.floor((combined.length - 1 - this.readOffset) / this.ratio)
    );
    if (estimatedOut === 0) {
      this.carry = combined;
      return new Float32Array(0);
    }

    const output = new Float32Array(estimatedOut);
    let pos = this.readOffset;

    for (let i = 0; i < estimatedOut; i++) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = combined[idx];
      const s1 = combined[Math.min(idx + 1, combined.length - 1)];
      output[i] = s0 + (s1 - s0) * frac;
      pos += this.ratio;
    }

    const consumedInt = Math.floor(pos);
    this.readOffset = pos - consumedInt;
    this.carry = combined.slice(consumedInt);

    return output;
  }

  reset(): void {
    this.carry = new Float32Array(0);
    this.readOffset = 0;
  }
}
