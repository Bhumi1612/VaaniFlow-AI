export const TARGET_SAMPLE_RATE = 16_000;

function validateRates(inputRate: number, targetRate: number): void {
  if (!Number.isFinite(inputRate) || !Number.isFinite(targetRate) || inputRate <= 0 || targetRate <= 0) {
    throw new Error('Sample rates must be positive numbers');
  }
}

function sanitizeSample(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Computes anti-aliased weighted-box average across [windowStart, windowEnd)
 * for downsampling (ratio > 1), preserving fractional boundary weights.
 */
function sampleWindowAverage(
  input: Float32Array,
  windowStart: number,
  windowEnd: number
): number {
  const clampedStart = Math.max(0, windowStart);
  const clampedEnd = Math.min(input.length, windowEnd);
  if (clampedEnd <= clampedStart) {
    const fallbackIdx = Math.min(input.length - 1, Math.max(0, Math.floor(clampedStart)));
    return sanitizeSample(input[fallbackIdx]);
  }

  const firstIdx = Math.floor(clampedStart);
  const lastIdx = Math.min(input.length - 1, Math.floor(clampedEnd));

  if (firstIdx === lastIdx) {
    return sanitizeSample(input[firstIdx]);
  }

  let weightedSum = 0;
  let totalWeight = 0;

  // Leading fractional sample
  const firstWeight = firstIdx + 1 - clampedStart;
  weightedSum += sanitizeSample(input[firstIdx]) * firstWeight;
  totalWeight += firstWeight;

  // Interior full-weight samples
  for (let idx = firstIdx + 1; idx < lastIdx; idx++) {
    weightedSum += sanitizeSample(input[idx]);
    totalWeight += 1;
  }

  // Trailing fractional sample
  const lastWeight = clampedEnd - lastIdx;
  if (lastWeight > 0) {
    weightedSum += sanitizeSample(input[lastIdx]) * lastWeight;
    totalWeight += lastWeight;
  }

  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

/**
 * Computes linearly interpolated sample at fractional index `srcPos` for upsampling.
 */
function sampleLinearAt(input: Float32Array, srcPos: number): number {
  const clampedPos = Math.max(0, Math.min(input.length - 1, srcPos));
  const idx = Math.floor(clampedPos);
  const frac = clampedPos - idx;
  const s0 = sanitizeSample(input[idx]);
  const s1 = sanitizeSample(input[Math.min(idx + 1, input.length - 1)]);
  return s0 + (s1 - s0) * frac;
}

/**
 * Resamples a Float32 mono audio buffer from `inputRate` to `targetRate` (default 16 kHz).
 * Uses fractional-weighted anti-aliased averaging when downsampling and linear interpolation when upsampling.
 */
export function resampleLinear(
  input: Float32Array,
  inputRate: number,
  targetRate = TARGET_SAMPLE_RATE
): Float32Array {
  validateRates(inputRate, targetRate);
  if (input.length === 0) {
    return new Float32Array(0);
  }
  if (inputRate === targetRate) {
    const copy = new Float32Array(input.length);
    for (let i = 0; i < input.length; i++) {
      copy[i] = sanitizeSample(input[i]);
    }
    return copy;
  }

  const ratio = inputRate / targetRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);

  if (ratio > 1) {
    for (let i = 0; i < outputLength; i++) {
      const start = i * ratio;
      output[i] = sampleWindowAverage(input, start, start + ratio);
    }
  } else {
    for (let i = 0; i < outputLength; i++) {
      output[i] = sampleLinearAt(input, i * ratio);
    }
  }

  return output;
}

/**
 * Stateful streaming resampler that preserves fractional sample phase across
 * consecutive AudioWorklet blocks and applies anti-aliased window averaging when downsampling.
 */
export class StreamingResampler {
  private readonly ratio: number;
  private carry: Float32Array = new Float32Array(0);
  private readOffset = 0;

  constructor(
    public readonly inputRate: number,
    public readonly targetRate = TARGET_SAMPLE_RATE
  ) {
    validateRates(inputRate, targetRate);
    this.ratio = inputRate / targetRate;
  }

  process(chunk: Float32Array): Float32Array {
    if (chunk.length === 0) {
      return new Float32Array(0);
    }
    if (this.inputRate === this.targetRate) {
      const copy = new Float32Array(chunk.length);
      for (let i = 0; i < chunk.length; i++) {
        copy[i] = sanitizeSample(chunk[i]);
      }
      return copy;
    }

    const combined = new Float32Array(this.carry.length + chunk.length);
    combined.set(this.carry, 0);
    combined.set(chunk, this.carry.length);

    // Ensure the full window [start, start + span) is contained inside `combined`
    const requiredLookahead = this.ratio > 1 ? this.ratio : 1;
    const available = combined.length - requiredLookahead - this.readOffset;
    if (available < 0) {
      this.carry = combined;
      return new Float32Array(0);
    }

    const outputLength = Math.floor(available / this.ratio) + 1;
    if (outputLength <= 0) {
      this.carry = combined;
      return new Float32Array(0);
    }

    const output = new Float32Array(outputLength);
    if (this.ratio > 1) {
      for (let i = 0; i < outputLength; i++) {
        const start = this.readOffset + i * this.ratio;
        output[i] = sampleWindowAverage(combined, start, start + this.ratio);
      }
    } else {
      for (let i = 0; i < outputLength; i++) {
        output[i] = sampleLinearAt(combined, this.readOffset + i * this.ratio);
      }
    }

    const nextReadPos = this.readOffset + outputLength * this.ratio;
    const consumedInt = Math.min(combined.length, Math.floor(nextReadPos));
    this.readOffset = nextReadPos - consumedInt;
    this.carry = combined.slice(consumedInt);

    return output;
  }

  /**
   * Flushes any trailing unconsumed samples from the carry buffer at end-of-stream and resets phase.
   */
  flush(): Float32Array {
    if (this.inputRate === this.targetRate || this.carry.length === 0) {
      this.reset();
      return new Float32Array(0);
    }

    const remaining = this.carry.length - this.readOffset;
    if (remaining <= 0.5) {
      this.reset();
      return new Float32Array(0);
    }

    const outputLength = Math.max(1, Math.round(remaining / this.ratio));
    const output = new Float32Array(outputLength);

    if (this.ratio > 1) {
      for (let i = 0; i < outputLength; i++) {
        const start = this.readOffset + i * this.ratio;
        output[i] = sampleWindowAverage(this.carry, start, start + this.ratio);
      }
    } else {
      for (let i = 0; i < outputLength; i++) {
        output[i] = sampleLinearAt(this.carry, this.readOffset + i * this.ratio);
      }
    }

    this.reset();
    return output;
  }

  reset(): void {
    this.carry = new Float32Array(0);
    this.readOffset = 0;
  }
}
