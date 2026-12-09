/**
 * AudioSpeechMeter — Real-time TTS & WebRTC voice lip-sync viseme analyzer.
 * Routes active speech audio through an AnalyserNode and produces smoothed
 * { active, amplitude, aa, ih, ou, ee, oh } weights at 60Hz with zero React renders.
 *
 * CALLING SPEC:
 *   attachSpeechAudioElement(audio: HTMLAudioElement) -> () => void
 *   attachSpeechMediaStream(stream: MediaStream) -> () => void
 *   sampleSpeechViseme() -> SpeechVisemeFrame
 *   Side effects: Creates a shared lightweight Web Audio AnalyserNode when speech plays.
 */

export interface SpeechVisemeFrame {
  active: boolean;
  amplitude: number;
  aa: number;
  ih: number;
  ou: number;
  ee: number;
  oh: number;
}

const SILENT_VISEME: SpeechVisemeFrame = {
  active: false,
  amplitude: 0,
  aa: 0,
  ih: 0,
  ou: 0,
  ee: 0,
  oh: 0,
};

let speechCtx: AudioContext | null = null;
let speechAnalyser: AnalyserNode | null = null;
let freqBuf = new Uint8Array(256);
let timeBuf = new Uint8Array(256);
let activeSources = 0;
const smoothed: SpeechVisemeFrame = { ...SILENT_VISEME };
const activityListeners = new Set<() => void>();

export function onSpeechVisemeActivity(listener: () => void): () => void {
  activityListeners.add(listener);
  return () => { activityListeners.delete(listener); };
}

function ensureSpeechAnalyser(): { ctx: AudioContext; analyser: AnalyserNode } | null {
  if (typeof window === 'undefined') return null;
  if (!speechCtx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    speechCtx = new AudioCtx();
    speechAnalyser = speechCtx.createAnalyser();
    speechAnalyser.fftSize = 512;
    speechAnalyser.smoothingTimeConstant = 0.55;
    freqBuf = new Uint8Array(speechAnalyser.frequencyBinCount);
    timeBuf = new Uint8Array(speechAnalyser.fftSize);
  }
  if (speechCtx.state === 'suspended') {
    void speechCtx.resume().catch(() => {});
  }
  return speechAnalyser ? { ctx: speechCtx, analyser: speechAnalyser } : null;
}

function releaseSource(): void {
  activeSources = Math.max(0, activeSources - 1);
  if (activeSources === 0 && speechCtx?.state === 'running') {
    void speechCtx.suspend().catch(() => {});
  }
}

export function attachSpeechAudioElement(audio: HTMLAudioElement): () => void {
  const engine = ensureSpeechAnalyser();
  if (!engine) return () => {};
  let source: MediaElementAudioSourceNode | null = null;
  try {
    source = engine.ctx.createMediaElementSource(audio);
    source.connect(engine.analyser);
    engine.analyser.connect(engine.ctx.destination);
    activeSources++;
    for (const listener of activityListeners) listener();
  } catch {
    return () => {};
  }
  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    try { source?.disconnect(); } catch { /* ignore */ }
    try { engine.analyser.disconnect(); } catch { /* ignore */ }
    releaseSource();
  };
}

export function attachSpeechMediaStream(stream: MediaStream): () => void {
  const engine = ensureSpeechAnalyser();
  if (!engine) return () => {};
  let source: MediaStreamAudioSourceNode | null = null;
  try {
    source = engine.ctx.createMediaStreamSource(stream);
    source.connect(engine.analyser);
    activeSources++;
    for (const listener of activityListeners) listener();
  } catch {
    return () => {};
  }
  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    try { source?.disconnect(); } catch { /* ignore */ }
    releaseSource();
  };
}

export function isSpeechMeterActive(): boolean {
  return activeSources > 0;
}

export function sampleSpeechViseme(): SpeechVisemeFrame {
  if (activeSources === 0 || !speechAnalyser || !speechCtx || speechCtx.state !== 'running') {
    smoothed.active = false;
    smoothed.amplitude *= 0.72;
    smoothed.aa *= 0.72;
    smoothed.ih *= 0.72;
    smoothed.ou *= 0.72;
    smoothed.ee *= 0.72;
    smoothed.oh *= 0.72;
    if (smoothed.amplitude < 0.01) Object.assign(smoothed, SILENT_VISEME);
    return smoothed;
  }

  speechAnalyser.getByteTimeDomainData(timeBuf);
  let sumSq = 0;
  for (let i = 0; i < timeBuf.length; i++) {
    const v = (timeBuf[i] - 128) / 128;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / timeBuf.length);
  const amp = Math.min(1, Math.max(0, (rms - 0.015) * 5.2));

  speechAnalyser.getByteFrequencyData(freqBuf);
  const binHz = speechCtx.sampleRate / speechAnalyser.fftSize;
  const bandAvg = (lowHz: number, highHz: number) => {
    const lo = Math.max(1, Math.floor(lowHz / binHz));
    const hi = Math.min(freqBuf.length - 1, Math.ceil(highHz / binHz));
    if (hi < lo) return 0;
    let sum = 0;
    for (let i = lo; i <= hi; i++) sum += freqBuf[i];
    return sum / ((hi - lo + 1) * 255);
  };

  // Approximate Japanese/Chinese vowel formant bands (F1/F2 spectral energy)
  const fLow = bandAvg(200, 600);
  const fMid = bandAvg(600, 1400);
  const fHigh = bandAvg(1400, 3200);
  const total = fLow + fMid + fHigh + 0.001;

  const targetAa = Math.min(1, amp * (0.45 + 1.15 * (fMid / total)));
  const targetOh = Math.min(1, amp * (0.25 + 1.1 * (fLow / total)));
  const targetOu = Math.min(1, amp * 0.85 * (fLow / total));
  const targetIh = Math.min(1, amp * 0.95 * (fHigh / total));
  const targetEe = Math.min(1, amp * 0.75 * ((fMid + fHigh) / (2 * total)));

  const k = 0.42;
  smoothed.active = amp > 0.03;
  smoothed.amplitude += (amp - smoothed.amplitude) * k;
  smoothed.aa += (targetAa - smoothed.aa) * k;
  smoothed.oh += (targetOh - smoothed.oh) * k;
  smoothed.ou += (targetOu - smoothed.ou) * k;
  smoothed.ih += (targetIh - smoothed.ih) * k;
  smoothed.ee += (targetEe - smoothed.ee) * k;
  return smoothed;
}
