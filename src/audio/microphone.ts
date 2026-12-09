import { concatInt16, float32ToInt16, PCM_CHUNK_SAMPLES_100MS, PcmFrameBuffer } from './pcm';
import { StreamingResampler, TARGET_SAMPLE_RATE } from './resampler';

export type MicrophoneErrorCode =
  | 'PERMISSION_DENIED'
  | 'NO_MICROPHONE'
  | 'NOT_SUPPORTED'
  | 'CAPTURE_FAILED';

export class MicrophoneError extends Error {
  constructor(
    public readonly code: MicrophoneErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'MicrophoneError';
  }
}

export interface MicrophoneCaptureCallbacks {
  onPcmFrame: (frame: Int16Array) => void;
  onLevel?: (rms: number, spectrum: Uint8Array) => void;
  onError?: (error: MicrophoneError) => void;
}

export class MicrophoneCapture {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private muteGainNode: GainNode | null = null;
  private resampler: StreamingResampler | null = null;
  private frameBuffer = new PcmFrameBuffer(PCM_CHUNK_SAMPLES_100MS);
  private spectrumBuffer = new Uint8Array(32);
  private stopped = false;

  async start(callbacks: MicrophoneCaptureCallbacks): Promise<{ inputSampleRate: number }> {
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      throw new MicrophoneError(
        'NOT_SUPPORTED',
        'This browser does not support Web Audio microphone capture.'
      );
    }

    if (this.stream || this.audioContext) {
      await this.stop();
    }

    this.stopped = false;
    this.frameBuffer.reset();

    this.stream = await acquireMicrophoneStream();

    try {
      const AudioCtx = window.AudioContext;
      this.audioContext = new AudioCtx({ latencyHint: 'interactive' });
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      if (!this.audioContext.audioWorklet) {
        throw new MicrophoneError(
          'NOT_SUPPORTED',
          'AudioWorklet is unavailable in this browser context (HTTPS or localhost is required).'
        );
      }

      await this.audioContext.audioWorklet.addModule('/audio-worklet.js');

      this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 64;
      this.spectrumBuffer = new Uint8Array(this.analyserNode.frequencyBinCount);

      this.workletNode = new AudioWorkletNode(this.audioContext, 'pcm-capture-processor');
      this.muteGainNode = this.audioContext.createGain();
      this.muteGainNode.gain.value = 0;

      this.resampler = new StreamingResampler(this.audioContext.sampleRate, TARGET_SAMPLE_RATE);

      this.workletNode.onprocessorerror = () => {
        if (this.stopped) return;
        const err = new MicrophoneError(
          'CAPTURE_FAILED',
          'AudioWorklet processor encountered a runtime error during microphone capture.'
        );
        void this.stop().then(() => {
          callbacks.onError?.(err);
        });
      };

      for (const track of this.stream.getTracks()) {
        track.onended = () => {
          if (this.stopped) return;
          const err = new MicrophoneError(
            'CAPTURE_FAILED',
            'Microphone input stream ended unexpectedly. Check your audio device connection.'
          );
          void this.stop().then(() => {
            callbacks.onError?.(err);
          });
        };
      }

      this.workletNode.port.onmessage = (event: MessageEvent) => {
        if (this.stopped) return;
        const data = event.data as { type?: string; samples?: Float32Array; rms?: number };
        if (data?.type !== 'audio' || !data.samples) return;

        const resampled = this.resampler?.process(data.samples);
        if (resampled && resampled.length > 0) {
          const int16 = float32ToInt16(resampled);
          const frames = this.frameBuffer.push(int16);
          for (const frame of frames) {
            callbacks.onPcmFrame(frame);
          }
        }

        if (callbacks.onLevel && this.analyserNode) {
          this.analyserNode.getByteFrequencyData(this.spectrumBuffer);
          callbacks.onLevel(data.rms ?? 0, this.spectrumBuffer);
        }
      };

      this.sourceNode.connect(this.analyserNode);
      this.analyserNode.connect(this.workletNode);
      this.workletNode.connect(this.muteGainNode);
      this.muteGainNode.connect(this.audioContext.destination);

      return { inputSampleRate: this.audioContext.sampleRate };
    } catch (err) {
      await this.stop();
      if (err instanceof MicrophoneError) {
        throw err;
      }
      throw new MicrophoneError(
        'CAPTURE_FAILED',
        err instanceof Error ? err.message : 'Failed to initialize audio processing pipeline.'
      );
    }
  }

  /**
   * Flushes any trailing samples held in the streaming resampler and PCM16 frame buffer.
   */
  flushRemaining(): Int16Array | null {
    const chunks: Int16Array[] = [];

    if (this.resampler) {
      const resampledTail = this.resampler.flush();
      if (resampledTail.length > 0) {
        const frames = this.frameBuffer.push(float32ToInt16(resampledTail));
        chunks.push(...frames);
      }
    }

    const tail = this.frameBuffer.flush();
    if (tail && tail.length > 0) {
      chunks.push(tail);
    }

    if (chunks.length === 0) {
      return null;
    }
    return chunks.length === 1 ? chunks[0] : concatInt16(chunks);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    try {
      this.workletNode?.port.postMessage({ type: 'stop' });
    } catch {
      // Ignore postMessage failure if port already closed
    }

    if (this.workletNode) {
      this.workletNode.onprocessorerror = null;
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
    }
    this.analyserNode?.disconnect();
    this.sourceNode?.disconnect();
    this.muteGainNode?.disconnect();

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }

    if (this.audioContext && this.audioContext.state !== 'closed') {
      try {
        await this.audioContext.close();
      } catch {
        // Ignore close errors during teardown
      }
    }

    this.workletNode = null;
    this.analyserNode = null;
    this.sourceNode = null;
    this.muteGainNode = null;
    this.stream = null;
    this.audioContext = null;
    this.resampler?.reset();
    this.resampler = null;
  }
}

async function acquireMicrophoneStream(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'OverconstrainedError') {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (fallbackErr) {
        throw classifyMediaError(fallbackErr);
      }
    }
    throw classifyMediaError(err);
  }
}

function classifyMediaError(err: unknown): MicrophoneError {
  if (err instanceof DOMException) {
    if (
      err.name === 'NotAllowedError' ||
      err.name === 'PermissionDeniedError' ||
      err.name === 'SecurityError'
    ) {
      return new MicrophoneError(
        'PERMISSION_DENIED',
        'Microphone permission was denied. Please allow microphone access in your browser settings.'
      );
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return new MicrophoneError(
        'NO_MICROPHONE',
        'No microphone device was detected. Connect a microphone and try again.'
      );
    }
  }
  return new MicrophoneError(
    'CAPTURE_FAILED',
    err instanceof Error ? err.message : 'Unable to access microphone.'
  );
}
