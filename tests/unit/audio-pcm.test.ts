import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MicrophoneCapture, MicrophoneError } from '@/audio/microphone';
import {
  base64ToInt16,
  computeRms,
  concatInt16,
  float32ToInt16,
  int16ToBase64,
  PCM_CHUNK_SAMPLES_100MS,
  PcmFrameBuffer,
} from '@/audio/pcm';
import { resampleLinear, StreamingResampler, TARGET_SAMPLE_RATE } from '@/audio/resampler';

describe('PCM conversion and frame buffering', () => {
  it('converts Float32 samples to clamped signed Int16 PCM and zeros non-finite values', () => {
    const input = new Float32Array([-1.5, -1.0, -0, 0.5, 1.0, 1.4, Number.NaN, Number.POSITIVE_INFINITY]);
    const pcm = float32ToInt16(input);

    expect(pcm[0]).toBe(-32768);
    expect(pcm[1]).toBe(-32768);
    expect(Object.is(pcm[2], 0)).toBe(true);
    expect(pcm[3]).toBe(Math.round(0.5 * 32767));
    expect(pcm[4]).toBe(32767);
    expect(pcm[5]).toBe(32767);
    expect(pcm[6]).toBe(0);
    expect(pcm[7]).toBe(0);
  });

  it('roundtrips Int16 PCM through little-endian Base64 including large buffers', () => {
    const small = new Int16Array([-32768, -1234, -1, 0, 1, 256, 32767]);
    expect(Array.from(base64ToInt16(int16ToBase64(small)))).toEqual(Array.from(small));
    expect(int16ToBase64(new Int16Array(0))).toBe('');
    expect(base64ToInt16('')).toHaveLength(0);

    // > 64 KB buffer verifies chunked Base64 encoding does not overflow call stack
    const large = new Int16Array(40_000);
    for (let i = 0; i < large.length; i++) {
      large[i] = ((i * 37) % 65536) - 32768;
    }
    expect(Array.from(base64ToInt16(int16ToBase64(large)))).toEqual(Array.from(large));
  });

  it('throws on odd-byte Base64 PCM16 payloads', () => {
    const oddBase64 = btoa('abc');
    expect(() => base64ToInt16(oddBase64)).toThrow(/even byte length/i);
  });

  it('buffers arbitrary sizes into exact 100ms (1600-sample) frames and tracks diagnostics', () => {
    const buf = new PcmFrameBuffer(PCM_CHUNK_SAMPLES_100MS);

    const chunkA = new Int16Array(1000).fill(42);
    const chunkB = new Int16Array(2500).fill(99);

    const frames1 = buf.push(chunkA);
    expect(frames1).toHaveLength(0);
    expect(buf.pendingCount).toBe(1000);
    expect(buf.bufferedDurationMs).toBe(63);

    const frames2 = buf.push(chunkB);
    expect(frames2).toHaveLength(2);
    expect(frames2[0]).toHaveLength(1600);
    expect(frames2[1]).toHaveLength(1600);
    expect(frames2[0][0]).toBe(42);
    expect(frames2[0][1000]).toBe(99);
    expect(buf.pendingCount).toBe(300);

    const tail = buf.flush();
    expect(tail).not.toBeNull();
    expect(tail).toHaveLength(300);
    expect(buf.pendingCount).toBe(0);
    expect(buf.flush()).toBeNull();
  });

  it('concatenates Int16 slices and computes RMS safely with NaN values', () => {
    const joined = concatInt16([new Int16Array([1, 2]), new Int16Array([3])]);
    expect(Array.from(joined)).toEqual([1, 2, 3]);

    expect(computeRms(new Float32Array([0, 0, 0, 0]))).toBe(0);
    expect(computeRms(new Float32Array([1, -1, 1, -1]))).toBeCloseTo(1, 5);
    expect(computeRms(new Float32Array([1, Number.NaN]))).toBeGreaterThan(0.5);
    expect(computeRms(new Int16Array([32767, -32768]))).toBeGreaterThan(0.99);
  });
});

describe('Sample-rate conversion', () => {
  it('passes through 16 kHz audio and sanitizes non-finite samples', () => {
    const input = new Float32Array([0.25, Number.NaN, -0.5]);
    const output = resampleLinear(input, 16_000, TARGET_SAMPLE_RATE);
    expect(output).toHaveLength(3);
    expect(output[0]).toBeCloseTo(0.25, 5);
    expect(output[1]).toBe(0);
    expect(output[2]).toBeCloseTo(-0.5, 5);
  });

  it('downsamples 48 kHz to 16 kHz with anti-aliased window averaging', () => {
    // 24 kHz alternating signal at 48 kHz (above 8 kHz Nyquist of 16 kHz) should be strongly attenuated
    const nyquistNoise = new Float32Array(480);
    for (let i = 0; i < nyquistNoise.length; i++) {
      nyquistNoise[i] = i % 2 === 0 ? 1 : -1;
    }
    const downsampled = resampleLinear(nyquistNoise, 48_000, 16_000);
    expect(downsampled).toHaveLength(160);
    expect(computeRms(downsampled)).toBeLessThan(0.35);
  });

  it('upsamples 8 kHz to 16 kHz via linear interpolation', () => {
    const input = new Float32Array([0, 1, 0, -1]);
    const output = resampleLinear(input, 8_000, 16_000);
    expect(output).toHaveLength(8);
    expect(output[1]).toBeCloseTo(0.5, 5);
  });

  it('streams 44.1 kHz blocks continuously without phase drift and flushes remainder', () => {
    const resampler = new StreamingResampler(44_100, 16_000);
    let totalOut = 0;
    const block = new Float32Array(128).fill(0.1);
    const blocks = Math.floor(44_100 / 128);
    for (let i = 0; i < blocks; i++) {
      const out = resampler.process(block);
      for (let j = 0; j < out.length; j++) {
        expect(out[j]).toBeCloseTo(0.1, 4);
      }
      totalOut += out.length;
    }
    const tail = resampler.flush();
    totalOut += tail.length;

    const expected = Math.round((blocks * 128 * 16_000) / 44_100);
    expect(Math.abs(totalOut - expected)).toBeLessThanOrEqual(2);
    expect(resampler.flush()).toHaveLength(0);
  });

  it('validates positive sample rates', () => {
    expect(() => resampleLinear(new Float32Array(10), 0, 16_000)).toThrow();
    expect(() => new StreamingResampler(-48_000, 16_000)).toThrow();
  });
});

describe('AudioWorklet PcmCaptureProcessor', () => {
  it('downmixes stereo to mono, batches 1024 samples, and flushes remainder on stop', () => {
    const workletPath = path.resolve(process.cwd(), 'public/audio-worklet.js');
    const code = fs.readFileSync(workletPath, 'utf8');

    const postedMessages: Array<{ type: string; samples: Float32Array; rms: number }> = [];
    let ProcessorCtor:
      | (new () => {
        port: { onmessage?: (ev: { data: unknown }) => void; postMessage: (msg: unknown) => void };
        process: (inputs: Float32Array[][]) => boolean;
      })
      | null = null;

    class MockAudioWorkletProcessor {
      port = {
        onmessage: undefined as ((ev: { data: unknown }) => void) | undefined,
        postMessage: (msg: unknown) => {
          postedMessages.push(msg as { type: string; samples: Float32Array; rms: number });
        },
      };
    }

    vm.runInNewContext(code, {
      AudioWorkletProcessor: MockAudioWorkletProcessor,
      registerProcessor: (_name: string, ctor: typeof ProcessorCtor) => {
        ProcessorCtor = ctor;
      },
      Float32Array,
      Number,
      Math,
    });

    expect(ProcessorCtor).not.toBeNull();
    const processor = new ProcessorCtor!();

    // Feed 9 blocks of 128 stereo samples (1152 total): 1 batch of 1024 emitted, 128 buffered
    const chL = new Float32Array(128).fill(0.8);
    const chR = new Float32Array(128).fill(0.2);
    chL[0] = Number.NaN; // verify NaN safety in channel average

    for (let i = 0; i < 9; i++) {
      expect(processor.process([[chL, chR]])).toBe(true);
    }

    expect(postedMessages).toHaveLength(1);
    expect(postedMessages[0].samples).toHaveLength(1024);
    expect(postedMessages[0].samples[0]).toBeCloseTo(0.2, 5);
    expect(postedMessages[0].samples[1]).toBeCloseTo(0.5, 5);
    expect(postedMessages[0].rms).toBeGreaterThan(0.45);

    // Stop flushes remaining 128 samples and returns false on subsequent process()
    processor.port.onmessage?.({ data: { type: 'stop' } });
    expect(postedMessages).toHaveLength(2);
    expect(postedMessages[1].samples).toHaveLength(128);
    expect(processor.process([[chL, chR]])).toBe(false);
  });
});

describe('MicrophoneCapture pipeline', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('throws NOT_SUPPORTED when Web Audio or getUserMedia is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const mic = new MicrophoneCapture();
    await expect(mic.start({ onPcmFrame: vi.fn() })).rejects.toMatchObject({
      code: 'NOT_SUPPORTED',
    });
  });

  it('classifies permission denied and falls back on OverconstrainedError', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Overconstrained', 'OverconstrainedError'))
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));

    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('AudioContext', class { });

    const mic = new MicrophoneCapture();
    await expect(mic.start({ onPcmFrame: vi.fn() })).rejects.toThrow(MicrophoneError);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia).toHaveBeenNthCalledWith(2, { audio: true });
  });

  it('resamples worklet audio, emits 100ms PCM16 frames, flushes tail, and reports unexpected track end', async () => {
    const track = {
      stop: vi.fn(),
      onended: null as (() => void) | null,
    };
    const stream = {
      getTracks: () => [track],
    };


    class MockAudioContext {
      sampleRate = 48_000;
      state = 'running';
      destination = {};
      audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockImplementation(async () => {
        this.state = 'closed';
      });
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createAnalyser = vi.fn(() => ({
        fftSize: 64,
        frequencyBinCount: 32,
        getByteFrequencyData: (buf: Uint8Array) => buf.fill(128),
        connect: vi.fn(),
        disconnect: vi.fn(),
      }));
      createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }));
    }

    class MockAudioWorkletNode {
      static instance: MockAudioWorkletNode | null = null;

      port = {
        onmessage: null as ((ev: { data: unknown }) => void) | null,
        postMessage: vi.fn(),
      };
      onprocessorerror: (() => void) | null = null;
      connect = vi.fn();
      disconnect = vi.fn();

      constructor() {
        MockAudioWorkletNode.instance = this;
      }
    }

    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
      },
    });
    vi.stubGlobal('AudioContext', MockAudioContext);
    vi.stubGlobal('window', { AudioContext: MockAudioContext });
    vi.stubGlobal('AudioWorkletNode', MockAudioWorkletNode);

    const emittedFrames: Int16Array[] = [];
    const onLevel = vi.fn();
    const onError = vi.fn();

    const mic = new MicrophoneCapture();
    const info = await mic.start({
      onPcmFrame: (frame) => emittedFrames.push(frame),
      onLevel,
      onError,
    });

    expect(info.inputSampleRate).toBe(48_000);
    expect(MockAudioWorkletNode.instance).not.toBeNull();

    // Send 5 batches of 1024 samples at 48 kHz = 5,120 input samples -> ~1,706 resampled @ 16 kHz -> 1 frame (1600) + tail
    for (let i = 0; i < 5; i++) {
      MockAudioWorkletNode.instance!.port.onmessage?.({
        data: { type: 'audio', samples: new Float32Array(1024).fill(0.25), rms: 0.25 },
      });
    }

    expect(emittedFrames).toHaveLength(1);
    expect(emittedFrames[0]).toHaveLength(1600);
    expect(onLevel).toHaveBeenCalledTimes(5);

    const tail = mic.flushRemaining();
    expect(tail).not.toBeNull();
    expect(tail!.length).toBeGreaterThan(90);

    // Unexpected track end triggers onError and cleans up
    track.onended?.();
    await new Promise((r) => setTimeout(r, 10));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalledTimes(1);
  });
});
