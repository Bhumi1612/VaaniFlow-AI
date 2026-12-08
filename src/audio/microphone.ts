import { float32ToInt16, PCM_CHUNK_SAMPLES_100MS, PcmFrameBuffer } from './pcm';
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

    this.stopped = false;
    this.frameBuffer.reset();

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      throw classifyMediaError(err);
    }

    try {
      const AudioCtx = window.AudioContext;
      this.audioContext = new AudioCtx({ latencyHint: 'interactive' });
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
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

      this.workletNode.port.onmessage = (event: MessageEvent) => {
        if (this.stopped) return;
        const data = event.data as { type?: string; samples?: Float32Array; rms?: number };
        if (data?.type !== 'audio' || !data.samples) return;

        const resampled = this.resampler!.process(data.samples);
        if (resampled.length > 0) {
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
      throw new MicrophoneError(
        'CAPTURE_FAILED',
        err instanceof Error ? err.message : 'Failed to initialize audio processing pipeline.'
      );
    }
  }

  flushRemaining(): Int16Array | null {
    return this.frameBuffer.flush();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    try {
      this.workletNode?.port.postMessage({ type: 'stop' });
    } catch {
      // Ignore postMessage failure if port already closed
    }

    this.workletNode?.disconnect();
    this.analyserNode?.disconnect();
    this.sourceNode?.disconnect();
    this.muteGainNode?.disconnect();

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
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

function classifyMediaError(err: unknown): MicrophoneError {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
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
