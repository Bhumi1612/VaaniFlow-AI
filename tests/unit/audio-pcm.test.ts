import { describe, expect, it } from 'vitest';
import {
  base64ToInt16,
  computeRms,
  float32ToInt16,
  int16ToBase64,
  PCM_CHUNK_SAMPLES_100MS,
  PcmFrameBuffer,
} from '@/audio/pcm';
import { resampleLinear, StreamingResampler, TARGET_SAMPLE_RATE } from '@/audio/resampler';

describe('PCM conversion and frame buffering', () => {
  it('converts Float32 samples to clamped signed Int16 PCM', () => {
    const input = new Float32Array([-1.5, -1.0, 0, 0.5, 1.0, 1.4]);
    const pcm = float32ToInt16(input);

    expect(pcm[0]).toBe(-32768);
    expect(pcm[1]).toBe(-32768);
    expect(pcm[2]).toBe(0);
    expect(pcm[3]).toBe(Math.round(0.5 * 32767));
    expect(pcm[4]).toBe(32767);
    expect(pcm[5]).toBe(32767);
  });

  it('roundtrips Int16 PCM through little-endian Base64', () => {
    const original = new Int16Array([-32768, -1234, -1, 0, 1, 256, 32767]);
    const b64 = int16ToBase64(original);
    const decoded = base64ToInt16(b64);

    expect(Array.from(decoded)).toEqual(Array.from(original));
  });

  it('buffers arbitrary sizes into exact 100ms (1600-sample) frames and flushes remainder', () => {
    const buf = new PcmFrameBuffer(PCM_CHUNK_SAMPLES_100MS);

    const chunkA = new Int16Array(1000).fill(42);
    const chunkB = new Int16Array(2500).fill(99);

    const frames1 = buf.push(chunkA);
    expect(frames1).toHaveLength(0);

    const frames2 = buf.push(chunkB);
    expect(frames2).toHaveLength(2);
    expect(frames2[0]).toHaveLength(1600);
    expect(frames2[1]).toHaveLength(1600);
    expect(frames2[0][0]).toBe(42);
    expect(frames2[0][1000]).toBe(99);

    const tail = buf.flush();
    expect(tail).not.toBeNull();
    expect(tail).toHaveLength(300);
    expect(buf.flush()).toBeNull();
  });

  it('computes normalized RMS energy', () => {
    expect(computeRms(new Float32Array([0, 0, 0, 0]))).toBe(0);
    expect(computeRms(new Float32Array([1, -1, 1, -1]))).toBeCloseTo(1, 5);
    expect(computeRms(new Int16Array([32767, -32768]))).toBeGreaterThan(0.99);
  });
});

describe('Sample-rate conversion', () => {
  it('passes through 16 kHz audio unchanged in length', () => {
    const input = new Float32Array(320).fill(0.25);
    const output = resampleLinear(input, 16_000, TARGET_SAMPLE_RATE);
    expect(output).toHaveLength(320);
    expect(output[0]).toBeCloseTo(0.25, 5);
  });

  it('downsamples 48 kHz to 16 kHz by 3x factor', () => {
    const input = new Float32Array(4800);
    for (let i = 0; i < input.length; i++) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / 48_000);
    }
    const output = resampleLinear(input, 48_000, 16_000);
    expect(output).toHaveLength(1600);
  });

  it('streams 44.1 kHz worklet blocks continuously to ~16 kHz sample count', () => {
    const resampler = new StreamingResampler(44_100, 16_000);
    let totalOut = 0;
    const block = new Float32Array(128).fill(0.1);
    // ~1 second = 44100 samples
    const blocks = Math.floor(44_100 / 128);
    for (let i = 0; i < blocks; i++) {
      totalOut += resampler.process(block).length;
    }
    // Should be very close to 16,000 * (blocks * 128 / 44100)
    const expected = Math.floor((blocks * 128 * 16_000) / 44_100);
    expect(Math.abs(totalOut - expected)).toBeLessThanOrEqual(3);
  });
});
