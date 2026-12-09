/**
 * WakePcmProcessor — AudioWorklet that resamples arbitrary host sample rates to 16 kHz mono,
 * applies a lightweight Pre-VAD RMS gate with hangover to eliminate 24/7 idle ONNX CPU wakeups,
 * and transfers 100ms (1600-sample) frames with zero copy.
 */
const TARGET_RATE = 16000;
const FRAME_SAMPLES = 1600;
const VAD_RMS_THRESHOLD = 0.0045;
const HANGOVER_FRAMES = 14; // ~1.4 seconds of tail after voice activity

class WakePcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(FRAME_SAMPLES);
    this.offset = 0;
    this.hangover = 0;
    this.energySq = 0;
    this.resamplePos = 0;
    this.lastSample = 0;
    this.ratio = sampleRate / TARGET_RATE;
  }

  emitFrame() {
    const rms = Math.sqrt(this.energySq / FRAME_SAMPLES);
    if (rms >= VAD_RMS_THRESHOLD) {
      this.hangover = HANGOVER_FRAMES;
    }
    if (this.hangover > 0) {
      this.hangover--;
      this.port.postMessage(this.frame, [this.frame.buffer]);
      this.frame = new Float32Array(FRAME_SAMPLES);
    }
    this.offset = 0;
    this.energySq = 0;
  }

  pushSample(value) {
    this.frame[this.offset++] = value;
    this.energySq += value * value;
    if (this.offset === FRAME_SAMPLES) {
      this.emitFrame();
    }
  }

  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples || samples.length === 0) return true;

    if (Math.abs(this.ratio - 1) < 0.001) {
      for (let i = 0; i < samples.length; i++) {
        this.pushSample(samples[i]);
      }
      return true;
    }

    // Linear interpolation resampler to 16 kHz when host hardware rejects 16 kHz AudioContext
    let pos = this.resamplePos;
    const len = samples.length;
    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = idx === 0 ? this.lastSample : samples[idx - 1];
      const s1 = samples[idx];
      this.pushSample(s0 + (s1 - s0) * frac);
      pos += this.ratio;
    }
    this.resamplePos = pos - len;
    this.lastSample = samples[len - 1];
    return true;
  }
}

registerProcessor('terpsi-wake-pcm', WakePcmProcessor);
