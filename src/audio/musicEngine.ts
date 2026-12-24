/**
 * TerpsiMusicEngine — Audio source controller and real-time beat/spectrum engine
 * supporting built-in synth (with Web Audio lookahead & zero node leaks), local files,
 * microphone listening, system loopback spectrum, and smooth Audio Ducking.
 *
 * CALLING SPEC:
 *   const engine = new TerpsiMusicEngine(systemAudio?: boolean);
 *   engine.play() / pause() / togglePlay() / sleep() / selectTrack(id, autoPlay?)
 *   engine.loadAudioFile(file) / startMicrophoneListen() / startSystemListen()
 *   engine.setVolume(v) / setDucked(ducked: boolean)
 *   engine.pushSystemSpectrum(frame) / sampleFrame(dt) -> AudioAnalysisFrame
 *   Side effects: Manages Web Audio graph, HTMLAudioElement, and microphone lease.
 */
import { classifyEnergy } from '../engine/danceStateMachine';
import type { AudioAnalysisFrame, AudioSourceMode, TrackInfo } from '../types/terpsi';
import { translateText } from '../i18n';
import { claimMicrophone, type MicrophoneLease } from './microphone';
import {
  LIVE_TRACKS,
  PATTERNS,
  playKick,
  playReminderChimeAudio,
  playSynthStepAudio,
  STUDIO_TRACKS,
} from './synthVoices';
import { SystemAudioAnalysis, type SystemSpectrum } from './systemAudioAnalysis';

export { STUDIO_TRACKS } from './synthVoices';

function foldBpmInterval(ms: number): number {
  let period = ms;
  while (period > 0 && period < 387) period *= 2;
  while (period > 800) period /= 2;
  return Math.max(380, Math.min(820, period));
}

// The microphone and master analysers use the same FFT size and sample rate.
// Retain double precision so the interpolated spectrum matches the live FFT.
function spectrumLayout(sampleRate: number, fftSize: number) {
  const binHz = sampleRate / fftSize;
  const maxBin = fftSize / 2 - 1;
  const hzToBin = (hz: number) => Math.max(1, Math.min(maxBin, Math.round(hz / binHz)));
  const bEnd = hzToBin(220);
  const mEnd = Math.max(bEnd + 1, hzToBin(2400));
  const hEnd = Math.max(mEnd + 1, hzToBin(12000));
  const ratio = Math.min(14000, sampleRate / 2) / 35;
  const positions = Float64Array.from({ length: 48 }, (_, i) => {
    const hz = 35 * Math.pow(ratio, i / 47);
    return Math.max(1, Math.min(maxBin - 1, hz / binHz));
  });
  return { bEnd, mEnd, hEnd, positions };
}

export class TerpsiMusicEngine {
  private ctx: AudioContext | null = null;
  private suspendTimer = 0;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private concertOutput: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private freqData = new Uint8Array(0);
  private spectrum: ReturnType<typeof spectrumLayout> | null = null;
  private readonly binsBuffer = new Array<number>(48).fill(0);
  private noiseBuffer: AudioBuffer | null = null;

  private mode: AudioSourceMode = 'synth';
  private isPlaying = false;
  private volume = 0.65;
  private ducked = false;
  private currentTrack: TrackInfo = STUDIO_TRACKS[0];
  private readonly systemAnalysis = new SystemAudioAnalysis();
  private readonly activityListeners = new Set<() => void>();
  private sourceRevision = 0;

  // Web Audio lookahead synth sequencer
  private schedulerTimer: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private playStartedAt = 0;
  private lastBeatTime = 0;
  private synthBeatPending = false;
  private synthKickEnv = 0;
  private synthMidEnv = 0;
  private synthHighEnv = 0;

  // External file audio element
  private fileAudioEl: HTMLAudioElement | null = null;
  private fileSourceNode: MediaElementAudioSourceNode | null = null;
  private fileObjectUrl: string | null = null;
  private customFileTrack: TrackInfo | null = null;

  // Live microphone stream
  private micStream: MediaStream | null = null;
  private micLease: MicrophoneLease | null = null;
  private pendingMicLease: MicrophoneLease | null = null;
  private micSourceNode: MediaStreamAudioSourceNode | null = null;

  // Adaptive framerate-independent beat detector for file/mic mode
  private bassAvg = 0;
  private bassVar = 0.01;
  private prevBassEnergy = 0;
  private beatHistory: number[] = [];
  private estimatedBpm = 120;
  private beatPhase = 0;
  private lastSampleAt = 0;

  constructor(systemAudio = false) {
    if (systemAudio) this.mode = 'system';
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    window.clearTimeout(this.suspendTimer);
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.duckGain = this.ctx.createGain();
      this.duckGain.gain.value = this.ducked ? 0.16 : 1.0;

      // 1024-point FFT (~46.9 Hz/bin at 48 kHz) gives true bass separation vs 256-point
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.65;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.spectrum = spectrumLayout(this.ctx.sampleRate, this.analyser.fftSize);

      this.masterGain.connect(this.duckGain);
      this.duckGain.connect(this.ctx.destination);
      this.masterGain.connect(this.analyser);

      const len = Math.floor(this.ctx.sampleRate * 0.25);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private suspendWhenIdle(delayMs = 900): void {
    window.clearTimeout(this.suspendTimer);
    if (!this.ctx || this.isPlaying || this.concertOutput) return;
    this.suspendTimer = window.setTimeout(() => {
      if (!this.isPlaying && !this.concertOutput && this.ctx?.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    }, delayMs);
  }

  public setDucked(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    const target = ducked ? 0.16 : 1.0;
    if (this.duckGain && this.ctx) {
      const tau = ducked ? 0.04 : 0.14;
      this.duckGain.gain.setTargetAtTime(target, this.ctx.currentTime, tau);
    }
    if (this.fileAudioEl && !this.fileSourceNode) {
      this.fileAudioEl.volume = this.volume * target;
    }
  }

  public setConcertBeatEnabled(enabled: boolean): boolean {
    if (!enabled) {
      this.concertOutput?.disconnect();
      this.concertOutput = null;
      this.suspendWhenIdle();
      return false;
    }
    if (this.concertOutput) return true;
    const context = this.ensureContext();
    if (!context || !this.masterGain) return false;
    this.concertOutput = context.createGain();
    this.concertOutput.connect(this.masterGain);
    return true;
  }

  public playConcertBeat(): void {
    if (this.concertOutput && this.ctx?.state === 'running') playKick(this.ctx, this.concertOutput, 0.34);
  }

  public getTrack(): TrackInfo {
    if (this.mode === 'file' && this.customFileTrack) return this.customFileTrack;
    if (this.mode === 'mic' || this.mode === 'system') return LIVE_TRACKS[this.mode];
    return this.currentTrack;
  }

  public getMode(): AudioSourceMode { return this.mode; }
  public getIsPlaying(): boolean { return this.isPlaying; }

  public onActivity(listener: () => void): () => void {
    this.activityListeners.add(listener);
    return () => { this.activityListeners.delete(listener); };
  }

  private notifyActivity(): void {
    for (const listener of this.activityListeners) listener();
  }

  public setVolume(v: number): void {
    if (!Number.isFinite(v)) return;
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
    if (this.fileAudioEl && !this.fileSourceNode) {
      this.fileAudioEl.volume = this.volume * (this.ducked ? 0.16 : 1.0);
    }
  }

  public selectTrack(trackId: string, autoPlay = true): TrackInfo {
    const shouldPlay = autoPlay || this.isPlaying;
    this.pause();
    const found = STUDIO_TRACKS.find((t) => t.id === trackId) ?? STUDIO_TRACKS[0];
    this.stopFile();
    this.mode = 'synth';
    this.currentTrack = found;
    this.estimatedBpm = found.bpm;
    this.stepIndex = 0;
    if (shouldPlay) this.play();
    return found;
  }

  public play(): void {
    if (this.isPlaying) return;
    if (this.mode === 'system') this.pause();
    this.ensureContext();
    if (this.mode === 'file' && this.fileAudioEl) {
      void this.playFile(this.fileAudioEl, ++this.sourceRevision).catch(() => {});
      return;
    }
    this.mode = 'synth';
    this.isPlaying = true;
    this.playStartedAt = performance.now();
    this.lastSampleAt = this.playStartedAt;
    this.restartSynthClock();
    this.notifyActivity();
  }

  public pause(): void {
    this.sourceRevision++;
    this.pendingMicLease?.release();
    this.pendingMicLease = null;
    this.isPlaying = false;
    this.synthBeatPending = false;
    this.synthKickEnv = this.synthMidEnv = this.synthHighEnv = 0;
    this.prevBassEnergy = this.lastBeatTime = this.bassAvg = this.beatPhase = 0;
    this.bassVar = 0.01;
    this.beatHistory = [];
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.fileAudioEl) this.fileAudioEl.pause();
    if (this.mode === 'mic') {
      this.stopMic();
      this.mode = 'synth';
    }
    if (this.mode === 'system') {
      this.systemAnalysis.reset();
      this.mode = 'synth';
    }
    this.suspendWhenIdle();
  }

  public togglePlay(): boolean {
    if (this.isPlaying || (this.mode === 'file' && this.fileAudioEl?.paused === false)) {
      this.pause();
    } else {
      this.play();
    }
    return this.isPlaying || (this.mode === 'file' && this.fileAudioEl?.paused === false);
  }

  public sleep(): void {
    if (this.mode !== 'system') {
      this.pause();
      return;
    }
    this.sourceRevision++;
    this.systemAnalysis.reset();
    this.suspendWhenIdle();
  }

  private async playFile(audioEl: HTMLAudioElement, revision: number): Promise<boolean> {
    try {
      await audioEl.play();
    } catch (error) {
      if (revision !== this.sourceRevision) return false;
      throw error;
    }
    if (revision !== this.sourceRevision) {
      audioEl.pause();
      return false;
    }
    this.isPlaying = true;
    this.ensureContext();
    this.playStartedAt = performance.now();
    this.lastSampleAt = this.playStartedAt;
    this.notifyActivity();
    return true;
  }

  public async loadAudioFile(file: File): Promise<TrackInfo | null> {
    this.pause();
    const ctx = this.ensureContext();
    const revision = this.sourceRevision;
    this.stopMic();
    this.stopFile();

    const url = URL.createObjectURL(file);
    this.fileObjectUrl = url;
    const audioEl = new Audio();
    audioEl.src = url;
    audioEl.loop = true;
    this.fileAudioEl = audioEl;

    try {
      if (ctx && this.masterGain) {
        this.fileSourceNode = ctx.createMediaElementSource(audioEl);
        this.fileSourceNode.connect(this.masterGain);
      } else {
        audioEl.volume = this.volume * (this.ducked ? 0.16 : 1.0);
      }
      const cleanName = file.name.replace(/\.[^.]+$/, '') || file.name;
      this.customFileTrack = {
        id: `local-${Date.now()}`,
        title: cleanName,
        artist: translateText('Local Audio File'),
        genre: translateText('Custom Track'),
        bpm: 122,
        energyProfile: 'high',
        accentColor: '#e2b46a',
        durationSec: 180,
      };
      this.mode = 'file';
      this.estimatedBpm = 122;
      return (await this.playFile(audioEl, revision)) ? this.customFileTrack : null;
    } catch (error) {
      this.stopFile();
      this.mode = 'synth';
      this.suspendWhenIdle();
      throw error;
    }
  }

  public async startMicrophoneListen(): Promise<boolean> {
    if (this.mode === 'mic') this.pause();
    const ctx = this.ensureContext();
    if (!ctx || !this.analyser || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(translateText('Microphone access is unavailable in this environment.'));
    }
    const lease = claimMicrophone('music', () => {
      this.pause();
      this.notifyActivity();
    });
    const revision = ++this.sourceRevision;
    this.pendingMicLease = lease;
    const stream = await lease.open(true).catch((error) => {
      lease.release();
      if (this.pendingMicLease === lease) this.pendingMicLease = null;
      if (revision !== this.sourceRevision) return null;
      throw error;
    });
    if (this.pendingMicLease === lease) this.pendingMicLease = null;
    if (revision !== this.sourceRevision || !stream) {
      lease.release();
      return false;
    }
    let source: MediaStreamAudioSourceNode;
    let analyser: AnalyserNode;
    try {
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = this.analyser.fftSize;
      analyser.smoothingTimeConstant = this.analyser.smoothingTimeConstant;
      source.connect(analyser);
    } catch (error) {
      lease.release();
      this.suspendWhenIdle();
      throw error;
    }
    this.pause();
    this.stopFile();
    this.micStream = stream;
    this.micLease = lease;
    this.micSourceNode = source;
    this.micAnalyser = analyser;
    this.mode = 'mic';
    this.isPlaying = true;
    this.ensureContext();
    this.estimatedBpm = 120;
    this.playStartedAt = performance.now();
    this.lastSampleAt = this.playStartedAt;
    stream.getAudioTracks().forEach((track) => track.addEventListener('ended', () => {
      if (this.micStream !== stream || stream.getAudioTracks().some((item) => item.readyState === 'live')) return;
      this.pause();
      this.notifyActivity();
    }));
    this.notifyActivity();
    return true;
  }

  public startSystemListen(): void {
    this.pause();
    this.stopFile();
    this.systemAnalysis.reset();
    this.mode = 'system';
  }

  public pushSystemSpectrum(frame: SystemSpectrum): void {
    if (this.mode === 'system' && this.systemAnalysis.push(frame, performance.now())) this.notifyActivity();
  }

  public resetSystemSpectrum(): void {
    this.systemAnalysis.reset();
  }

  private stopMic(): void {
    if (this.micSourceNode) {
      try { this.micSourceNode.disconnect(); } catch { /* ignore */ }
      this.micSourceNode = null;
    }
    this.micLease?.release();
    this.micLease = null;
    this.micStream = null;
    this.micAnalyser = null;
  }

  private stopFile(): void {
    if (this.fileAudioEl) {
      this.fileAudioEl.pause();
      this.fileAudioEl.removeAttribute('src');
      this.fileAudioEl.load();
      this.fileAudioEl = null;
    }
    if (this.fileSourceNode) {
      try { this.fileSourceNode.disconnect(); } catch { /* ignore */ }
      this.fileSourceNode = null;
    }
    if (this.fileObjectUrl) {
      URL.revokeObjectURL(this.fileObjectUrl);
      this.fileObjectUrl = null;
    }
    this.customFileTrack = null;
  }

  public playReminderChime(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const output = this.masterGain;
    const trigger = () => {
      const durationMs = playReminderChimeAudio(ctx, output);
      this.suspendWhenIdle(durationMs + 500);
    };
    if (ctx.state === 'running') trigger();
    else void ctx.resume().then(trigger).catch(() => {});
  }

  private restartSynthClock(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    const stepSec = 60 / this.currentTrack.bpm / 4;
    const ctx = this.ctx;
    this.nextStepTime = ctx ? ctx.currentTime + 0.02 : 0;

    const scheduleAhead = () => {
      if (!this.isPlaying || this.mode !== 'synth') return;
      const activeCtx = this.ctx;
      if (!activeCtx || activeCtx.state !== 'running') {
        // Headless/suspended fallback: advance procedural envelope smoothly
        this.applySynthEnvelope(this.stepIndex);
        this.stepIndex = (this.stepIndex + 1) % 64;
        return;
      }
      if (this.nextStepTime < activeCtx.currentTime - 0.15) {
        this.nextStepTime = activeCtx.currentTime + 0.02;
      }
      while (this.nextStepTime < activeCtx.currentTime + 0.1) {
        const step = this.stepIndex;
        const pattern = PATTERNS[this.currentTrack.id] ?? PATTERNS['midnight-lyre'];
        this.applySynthEnvelope(step);
        if (this.masterGain) {
          playSynthStepAudio(activeCtx, this.masterGain, this.noiseBuffer, pattern, step, this.nextStepTime);
        }
        this.nextStepTime += stepSec;
        this.stepIndex = (this.stepIndex + 1) % 64;
      }
    };

    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (this.isPlaying && this.mode === 'synth') {
          this.nextStepTime = ctx.currentTime + 0.02;
          scheduleAhead();
        }
      }).catch(() => {});
    } else {
      scheduleAhead();
    }
    this.schedulerTimer = window.setInterval(scheduleAhead, 25);
  }

  private applySynthEnvelope(globalStep: number): void {
    const pattern = PATTERNS[this.currentTrack.id] ?? PATTERNS['midnight-lyre'];
    const barStep = globalStep % 16;
    const chorusBoost = globalStep >= 16 ? 1.15 : 0.78;
    if (pattern.kickSteps.includes(barStep)) {
      this.synthKickEnv = Math.min(1, 0.95 * pattern.energyBoost * chorusBoost);
      this.synthBeatPending = true;
    }
    if (pattern.snareSteps.includes(barStep) || barStep % 4 === 0) {
      this.synthMidEnv = Math.min(1, 0.78 * pattern.energyBoost * chorusBoost);
    }
    if (pattern.hatSteps.includes(barStep)) {
      this.synthHighEnv = Math.min(1, 0.65 * pattern.energyBoost * chorusBoost);
    }
  }

  public sampleFrame(dt: number): AudioAnalysisFrame {
    if (this.mode === 'system') return this.systemAnalysis.sample(performance.now());

    const bins = this.binsBuffer;
    if (!this.isPlaying) {
      bins.fill(0);
      this.synthKickEnv *= Math.exp(-8 * dt);
      this.synthMidEnv *= Math.exp(-8 * dt);
      this.synthHighEnv *= Math.exp(-8 * dt);
      return {
        isPlaying: false,
        bass: 0,
        mid: 0,
        high: 0,
        rms: 0,
        bpm: this.currentTrack.bpm,
        isBeat: false,
        beatPhase: 0,
        energyLevel: 'low',
        bins,
      };
    }

    this.synthKickEnv *= Math.exp(-6.5 * dt);
    this.synthMidEnv *= Math.exp(-5.0 * dt);
    this.synthHighEnv *= Math.exp(-9.0 * dt);

    let bass = 0;
    let mid = 0;
    let high = 0;
    let rms = 0;
    let hasLiveFft = false;

    const analyser = this.mode === 'mic' ? this.micAnalyser : this.analyser;
    if (analyser && this.ctx && this.spectrum) {
      analyser.getByteFrequencyData(this.freqData);
      const { bEnd, mEnd, hEnd, positions } = this.spectrum;
      const avgRange = (lo: number, hi: number) => {
        let sum = 0;
        for (let i = lo; i <= hi; i++) sum += this.freqData[i];
        return sum / ((hi - lo + 1) * 255);
      };
      const bRaw = avgRange(1, bEnd);
      const mRaw = avgRange(bEnd + 1, mEnd);
      const hRaw = avgRange(mEnd + 1, hEnd);

      if (bRaw + mRaw + hRaw > 0.02) {
        hasLiveFft = true;
        bass = Math.min(1, bRaw * 1.35);
        mid = Math.min(1, mRaw * 1.45);
        high = Math.min(1, hRaw * 1.7);
        rms = Math.min(1, bass * 0.5 + mid * 0.35 + high * 0.15);

        for (let i = 0; i < positions.length; i++) {
          const fIdx = positions[i];
          const i0 = Math.floor(fIdx);
          const frac = fIdx - i0;
          bins[i] = (this.freqData[i0] * (1 - frac) + this.freqData[i0 + 1] * frac) / 255;
        }
      }
    }

    const now = performance.now();
    const dtMs = this.lastSampleAt > 0 ? Math.max(0, Math.min(160, now - this.lastSampleAt)) : 16;
    this.lastSampleAt = now;
    const bpm = this.mode === 'synth' ? this.currentTrack.bpm : this.estimatedBpm;
    const beatPeriodMs = (60 / bpm) * 1000;

    if (this.mode === 'synth' && !hasLiveFft) {
      bass = this.synthKickEnv;
      mid = this.synthMidEnv;
      high = this.synthHighEnv;
      rms = bass * 0.5 + mid * 0.35 + high * 0.15;
      for (let i = 0; i < 48; i++) {
        const norm = i / 47;
        const wave = 0.55 + 0.45 * Math.sin(now * 0.008 + i * 0.42);
        const bandVal = norm < 0.25 ? bass : norm < 0.65 ? mid : high;
        bins[i] = Math.max(0.04, Math.min(1, bandVal * wave));
      }
    } else if (this.mode === 'synth' && hasLiveFft) {
      bass = Math.max(bass, this.synthKickEnv * 0.85);
      mid = Math.max(mid, this.synthMidEnv * 0.6);
      high = Math.max(high, this.synthHighEnv * 0.5);
    }

    let isBeat = false;
    if (this.mode === 'synth') {
      isBeat = this.synthBeatPending;
      this.synthBeatPending = false;
      this.beatPhase = ((now - this.playStartedAt) % beatPeriodMs) / beatPeriodMs;
    } else {
      const alpha = 1 - Math.exp(-dtMs / 240);
      const diff = bass - this.bassAvg;
      const threshold = this.bassAvg + Math.max(0.08, Math.sqrt(this.bassVar) * 1.25);
      const rateNormDelta = (bass - this.prevBassEnergy) * (16.67 / Math.max(4, dtMs));
      if (bass > 0.26 && bass >= threshold && rateNormDelta > 0.035 && now - this.lastBeatTime > 270) {
        isBeat = true;
        if (this.lastBeatTime > 0 && now - this.lastBeatTime < 1200) {
          this.beatHistory.push(foldBpmInterval(now - this.lastBeatTime));
          if (this.beatHistory.length > 7) this.beatHistory.shift();
          const ordered = [...this.beatHistory].sort((a, b) => a - b);
          const median = ordered[Math.floor(ordered.length / 2)];
          if (Number.isFinite(median) && median > 300 && median < 1000) {
            this.estimatedBpm = Math.round(60000 / median);
          }
        }
        this.lastBeatTime = now;
        const err = this.beatPhase > 0.5 ? 1 - this.beatPhase : -this.beatPhase;
        this.beatPhase = (this.beatPhase + err * 0.35 + 1) % 1;
      }
      this.bassAvg += diff * alpha;
      this.bassVar += (diff * diff - this.bassVar) * alpha;
      this.beatPhase = (this.beatPhase + dtMs / beatPeriodMs) % 1;
    }
    this.prevBassEnergy = bass;

    return {
      isPlaying: true,
      bass,
      mid,
      high,
      rms,
      bpm,
      isBeat,
      beatPhase: this.beatPhase,
      energyLevel: classifyEnergy(bass, mid, high, rms),
      bins,
    };
  }

  public dispose(): void {
    this.pause();
    this.setConcertBeatEnabled(false);
    window.clearTimeout(this.suspendTimer);
    this.stopMic();
    this.stopFile();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
