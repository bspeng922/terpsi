/**
 * SystemAudioAnalysis — Adaptive onset detection (bass transient + spectral flux),
 * octave-folded tempo estimation (75-155 BPM perceptual prior), and smooth soft-PLL
 * beat phase tracker for system loopback audio frames.
 *
 * CALLING SPEC:
 *   const analysis = new SystemAudioAnalysis();
 *   analysis.push(frame: SystemSpectrum, nowMs: number) -> boolean (true on idle->playing wake)
 *   analysis.sample(nowMs: number) -> AudioAnalysisFrame
 *   analysis.reset() -> void
 *   Side effects: None (pure deterministic stateful signal analyzer).
 */
import { classifyEnergy } from '../engine/danceStateMachine';
import type { AudioAnalysisFrame } from '../types/terpsi';

export interface SystemSpectrum {
  bass: number;
  mid: number;
  high: number;
  rms: number;
  bins: number[];
  ts_ms?: number;
}

const SILENCE: SystemSpectrum = { bass: 0, mid: 0, high: 0, rms: 0, bins: new Array<number>(48).fill(0) };
const MIN_RMS = 0.004;
const START_MS = 450;
const STOP_MS = 900;

function foldTempoPeriod(rawMs: number): number {
  let period = rawMs;
  while (period > 0 && period < 387) period *= 2; // >155 BPM -> fold down an octave
  while (period > 800) period /= 2; // <75 BPM -> fold up an octave
  return Math.max(380, Math.min(820, period));
}

export class SystemAudioAnalysis {
  private spectrum = SILENCE;
  private lastFrameAt = -Infinity;
  private firstSoundAt = -Infinity;
  private lastSoundAt = -Infinity;
  private playing = false;
  private beatAt = -Infinity;
  private beatPending = false;
  private period = 500;
  private intervals: number[] = [];
  private bassAvg = 0;
  private bassVar = 0.01;
  private phase = 0;
  private lastPhaseAt = -Infinity;

  reset() {
    this.spectrum = SILENCE;
    this.lastFrameAt = -Infinity;
    this.firstSoundAt = -Infinity;
    this.lastSoundAt = -Infinity;
    this.playing = false;
    this.beatAt = -Infinity;
    this.beatPending = false;
    this.period = 500;
    this.intervals = [];
    this.bassAvg = 0;
    this.bassVar = 0.01;
    this.phase = 0;
    this.lastPhaseAt = -Infinity;
  }

  push(frame: SystemSpectrum, now: number) {
    if (this.lastSoundAt !== -Infinity && now - this.lastSoundAt > STOP_MS) this.reset();
    const wasPlaying = this.playing;
    if (frame.rms >= MIN_RMS) {
      if (!this.playing && now - this.lastSoundAt > 160) this.firstSoundAt = now;
      this.lastSoundAt = now;
      this.playing ||= now - this.firstSoundAt >= START_MS;
    }

    // Spectral flux across low-frequency visualizer bins + bass delta
    let lowFlux = 0;
    const prevBins = this.spectrum.bins;
    const lowCount = Math.min(14, frame.bins.length, prevBins.length);
    for (let i = 0; i < lowCount; i++) {
      const diff = frame.bins[i] - prevBins[i];
      if (diff > 0) lowFlux += diff;
    }
    lowFlux = lowCount > 0 ? lowFlux / lowCount : 0;

    // Adaptive local bass mean/variance (handles compressed loud tracks without missing beats)
    const alpha = 0.14;
    const bassDiff = frame.bass - this.bassAvg;
    const adaptiveFloor = this.bassAvg + Math.max(0.06, Math.sqrt(this.bassVar) * 1.15);
    const delta = frame.bass - this.spectrum.bass;
    const strongStep = delta >= Math.max(0.065, this.spectrum.bass * 0.14);
    const adaptivePeak = frame.bass >= adaptiveFloor && (delta >= 0.045 || lowFlux >= 0.08);
    const interval = now - this.beatAt;

    if (frame.rms >= MIN_RMS && frame.bass > 0.20 && (strongStep || adaptivePeak) && interval > 270) {
      if (interval < 1200) {
        const folded = foldTempoPeriod(interval);
        this.intervals.push(folded);
        if (this.intervals.length > 7) this.intervals.shift();
        const ordered = [...this.intervals].sort((a, b) => a - b);
        const median = ordered[Math.floor(ordered.length / 2)];
        this.period = this.intervals.length === 1 ? median : this.period * 0.45 + median * 0.55;
      }
      this.beatAt = now;
      this.beatPending = true;
      // Soft PLL nudge toward beat phase 0 instead of jarring discontinuity
      const err = this.phase > 0.5 ? 1 - this.phase : -this.phase;
      this.phase = (this.phase + err * 0.35 + 1) % 1;
    }

    this.bassAvg += bassDiff * alpha;
    this.bassVar += (bassDiff * bassDiff - this.bassVar) * alpha;
    this.spectrum = frame;
    this.lastFrameAt = now;
    return !wasPlaying && this.playing;
  }

  sample(now: number): AudioAnalysisFrame {
    if (this.playing && now - this.lastSoundAt > STOP_MS) this.reset();
    const spectrum = this.playing && now - this.lastFrameAt <= 160 ? this.spectrum : SILENCE;
    const isBeat = this.playing && this.beatPending && now - this.beatAt <= 120;
    this.beatPending = false;

    if (this.playing) {
      if (Number.isFinite(this.lastPhaseAt)) {
        const dtMs = Math.max(0, Math.min(160, now - this.lastPhaseAt));
        this.phase = (this.phase + dtMs / this.period) % 1;
      }
      this.lastPhaseAt = now;
    } else {
      this.phase = 0;
      this.lastPhaseAt = -Infinity;
    }

    return {
      ...spectrum,
      isPlaying: this.playing,
      bpm: Math.round(60000 / this.period),
      isBeat,
      beatPhase: this.phase,
      energyLevel: classifyEnergy(spectrum.bass, spectrum.mid, spectrum.high, spectrum.rms),
    };
  }
}
