/**
 * AudioWorklet processor for low-latency microphone capture off the main UI thread.
 * Receives Float32 audio frames from the AudioContext and forwards mono samples
 * (plus instantaneous RMS level for waveform rendering) to the main thread.
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._stopped = false;
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'stop') {
        this._stopped = true;
      }
    };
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
    const frameLength = input[0].length;
    if (frameLength === 0) {
      return true;
    }

    // Downmix to mono if multiple channels are present
    const mono = new Float32Array(frameLength);
    let sumSquares = 0;

    if (channelCount === 1) {
      const ch0 = input[0];
      for (let i = 0; i < frameLength; i++) {
        const s = ch0[i];
        mono[i] = s;
        sumSquares += s * s;
      }
    } else {
      for (let i = 0; i < frameLength; i++) {
        let acc = 0;
        for (let ch = 0; ch < channelCount; ch++) {
          acc += input[ch][i];
        }
        const s = acc / channelCount;
        mono[i] = s;
        sumSquares += s * s;
      }
    }

    const rms = Math.sqrt(sumSquares / frameLength);

    // Transfer the underlying ArrayBuffer to avoid copying overhead
    this.port.postMessage(
      {
        type: 'audio',
        samples: mono,
        rms,
      },
      [mono.buffer]
    );

    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
