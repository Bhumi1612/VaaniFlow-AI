/**
 * AudioWorklet processor for low-latency microphone capture off the main UI thread.
 * Downmixes channels to mono, batches render quanta to reduce cross-thread postMessage
 * overhead, computes RMS energy, and flushes any remaining samples on stop.
 */
const DEFAULT_BATCH_SAMPLES = 1024; // ~21.3ms at 48 kHz; keeps UI/main-thread IPC low

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._stopped = false;
    this._batchSize = DEFAULT_BATCH_SAMPLES;
    this._staging = new Float32Array(this._batchSize);
    this._offset = 0;
    this._sumSquares = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'configure' && Number.isInteger(msg.batchSamples) && msg.batchSamples >= 128) {
        this._flushStaging();
        this._batchSize = Math.min(4096, msg.batchSamples);
        this._staging = new Float32Array(this._batchSize);
      } else if (msg.type === 'stop') {
        this._flushStaging();
        this._stopped = true;
      }
    };
  }

  _flushStaging() {
    if (this._offset === 0) return;

    const out = this._staging.slice(0, this._offset);
    const rms = Math.min(1, Math.sqrt(this._sumSquares / this._offset));
    this._offset = 0;
    this._sumSquares = 0;

    this.port.postMessage(
      {
        type: 'audio',
        samples: out,
        rms,
      },
      [out.buffer]
    );
  }

  process(inputs) {
    if (this._stopped) {
      return false;
    }

    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channelCount = input.length;
    const ch0 = input[0];
    if (!ch0 || ch0.length === 0) {
      return true;
    }

    const frameLength = ch0.length;

    if (channelCount === 1) {
      for (let i = 0; i < frameLength; i++) {
        const raw = ch0[i];
        const sample = Number.isFinite(raw) ? raw : 0;
        this._pushSample(sample);
      }
    } else {
      for (let i = 0; i < frameLength; i++) {
        let acc = 0;
        let validChannels = 0;
        for (let ch = 0; ch < channelCount; ch++) {
          const channelData = input[ch];
          if (channelData && i < channelData.length) {
            const raw = channelData[i];
            if (Number.isFinite(raw)) {
              acc += raw;
              validChannels++;
            }
          }
        }
        const sample = validChannels > 0 ? acc / validChannels : 0;
        this._pushSample(sample);
      }
    }

    return true;
  }

  _pushSample(sample) {
    this._staging[this._offset++] = sample;
    this._sumSquares += sample * sample;

    if (this._offset >= this._batchSize) {
      this._flushStaging();
    }
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
