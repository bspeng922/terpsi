/**
 * SynthVoices — Pure Web Audio synthesizer tracks, patterns, and leak-free voice generators.
 * Every transient oscillator, buffer source, filter, and gain node disconnects cleanly on `ended`.
 *
 * CALLING SPEC:
 *   STUDIO_TRACKS: TrackInfo[]
 *   LIVE_TRACKS: Record<'mic' | 'system', TrackInfo>
 *   PATTERNS: Record<string, SynthPattern>
 *   playKick(ctx, output, peak, at?) -> void
 *   playSynthStepAudio(ctx, output, noiseBuffer, pattern, globalStep, at) -> void
 *   playReminderChimeAudio(ctx, output) -> number (durationMs)
 *   Side effects: Schedules transient Web Audio nodes on the provided AudioContext.
 */
import type { TrackInfo } from '../types/terpsi';

export const STUDIO_TRACKS: TrackInfo[] = [
  {
    id: 'midnight-lyre',
    title: 'Midnight Lyre',
    artist: 'Terpsi Studio Ensemble',
    genre: 'City Pop / Nu-Disco',
    bpm: 118,
    energyProfile: 'mid',
    accentColor: '#e2b46a',
    durationSec: 180,
  },
  {
    id: 'starlight-chorus',
    title: 'Starlight Chorus',
    artist: 'Terpsi Studio Ensemble',
    genre: 'Idol Synth-Pop',
    bpm: 132,
    energyProfile: 'high',
    accentColor: '#67b7e1',
    durationSec: 165,
  },
  {
    id: 'velvet-dusk',
    title: 'Velvet Dusk',
    artist: 'Terpsi Studio Ensemble',
    genre: 'Warm Lo-Fi Groove',
    bpm: 88,
    energyProfile: 'low',
    accentColor: '#c98e72',
    durationSec: 210,
  },
  {
    id: 'hyper-muse',
    title: 'Hyper Muse',
    artist: 'Terpsi Studio Ensemble',
    genre: 'Electro House',
    bpm: 128,
    energyProfile: 'high',
    accentColor: '#e08b58',
    durationSec: 174,
  },
];

export const LIVE_TRACKS: Record<'mic' | 'system', TrackInfo> = {
  mic: {
    id: 'live-mic', title: 'Live Microphone', artist: '', genre: 'Ambient Sound',
    bpm: 120, energyProfile: 'mid', accentColor: '#e2b46a', durationSec: 0,
  },
  system: {
    id: 'system-audio', title: 'System Audio', artist: '', genre: 'System Playback',
    bpm: 120, energyProfile: 'mid', accentColor: '#e2b46a', durationSec: 0,
  },
};

export interface SynthPattern {
  kickSteps: number[];
  snareSteps: number[];
  hatSteps: number[];
  bassNotes: number[];
  chordNotes: number[][];
  leadNotes: (number | null)[];
  energyBoost: number;
}

export const PATTERNS: Record<string, SynthPattern> = {
  'midnight-lyre': {
    kickSteps: [0, 4, 8, 10, 12],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 3, 4, 6, 8, 10, 12, 14, 15],
    bassNotes: [55, 55, 65.41, 73.42, 82.41, 73.42, 65.41, 61.74],
    chordNotes: [
      [220, 261.63, 329.63, 392.0],
      [196, 246.94, 293.66, 369.99],
      [174.61, 220, 261.63, 329.63],
      [164.81, 196, 246.94, 329.63],
    ],
    leadNotes: [440, null, 523.25, 587.33, 659.25, null, 587.33, 523.25, 493.88, null, 440, 392, 440, null, 523.25, null],
    energyBoost: 0.72,
  },
  'starlight-chorus': {
    kickSteps: [0, 4, 8, 12, 14],
    snareSteps: [4, 12],
    hatSteps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    bassNotes: [65.41, 65.41, 73.42, 82.41, 98.0, 82.41, 73.42, 65.41],
    chordNotes: [
      [261.63, 329.63, 392.0, 493.88],
      [293.66, 369.99, 440.0, 523.25],
      [329.63, 392.0, 493.88, 587.33],
      [246.94, 293.66, 369.99, 493.88],
    ],
    leadNotes: [523.25, 659.25, 783.99, 659.25, 880, null, 783.99, 659.25, 587.33, 659.25, 783.99, 880, 1046.5, null, 783.99, 659.25],
    energyBoost: 0.96,
  },
  'velvet-dusk': {
    kickSteps: [0, 6, 8],
    snareSteps: [4, 12],
    hatSteps: [0, 2, 4, 6, 8, 10, 12, 14],
    bassNotes: [55, 55, 49, 49, 43.65, 43.65, 49, 55],
    chordNotes: [
      [220, 261.63, 329.63, 392],
      [196, 246.94, 293.66, 349.23],
      [174.61, 220, 261.63, 311.13],
      [196, 246.94, 293.66, 392],
    ],
    leadNotes: [392, null, null, 440, 392, null, 329.63, null, 293.66, null, 329.63, null, 392, null, null, null],
    energyBoost: 0.45,
  },
  'hyper-muse': {
    kickSteps: [0, 4, 8, 12],
    snareSteps: [4, 12, 15],
    hatSteps: [2, 6, 10, 14, 15],
    bassNotes: [49, 49, 55, 65.41, 73.42, 65.41, 55, 49],
    chordNotes: [
      [196, 246.94, 329.63, 392],
      [220, 261.63, 329.63, 440],
      [261.63, 329.63, 392, 523.25],
      [246.94, 293.66, 369.99, 493.88],
    ],
    leadNotes: [587.33, 587.33, null, 659.25, 783.99, null, 659.25, 587.33, 783.99, 880, null, 783.99, 987.77, null, 880, 783.99],
    energyBoost: 1.0,
  },
};

function disconnectOnEnd(source: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
  source.addEventListener('ended', () => {
    try { source.disconnect(); } catch { /* ignore */ }
    for (const node of nodes) {
      try { node.disconnect(); } catch { /* ignore */ }
    }
  }, { once: true });
}

export function playKick(context: AudioContext, output: AudioNode, peak: number, at = context.currentTime): void {
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.frequency.setValueAtTime(140, at);
  osc.frequency.exponentialRampToValueAtTime(42, at + 0.11);
  gain.gain.setValueAtTime(peak, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
  osc.connect(gain).connect(output);
  disconnectOnEnd(osc, gain);
  osc.start(at);
  osc.stop(at + 0.22);
}

export function playReminderChimeAudio(ctx: AudioContext, output: AudioNode): number {
  const now = ctx.currentTime;
  const notes = [587.33, 880, 1174.66];
  notes.forEach((freq, idx) => {
    const start = now + idx * 0.11;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    osc.connect(gain).connect(output);
    disconnectOnEnd(osc, gain);
    osc.start(start);
    osc.stop(start + 0.48);
  });
  return 800;
}

export function playSynthStepAudio(
  ctx: AudioContext,
  master: AudioNode,
  noiseBuffer: AudioBuffer | null,
  pattern: SynthPattern,
  globalStep: number,
  now: number,
): void {
  const barStep = globalStep % 16;
  const barIndex = Math.floor(globalStep / 16) % 4;
  const isChorusBar = globalStep >= 16;

  if (pattern.kickSteps.includes(barStep)) playKick(ctx, master, 0.45, now);

  if (pattern.snareSteps.includes(barStep) && noiseBuffer) {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    noise.connect(filter).connect(gain).connect(master);
    disconnectOnEnd(noise, filter, gain);
    noise.start(now);
    noise.stop(now + 0.15);
  }

  if (pattern.hatSteps.includes(barStep) && noiseBuffer) {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(barStep % 2 === 0 ? 0.08 : 0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    noise.connect(hp).connect(gain).connect(master);
    disconnectOnEnd(noise, hp, gain);
    noise.start(now);
    noise.stop(now + 0.05);
  }

  if (barStep % 2 === 0) {
    const bassFreq = pattern.bassNotes[Math.floor(barStep / 2) % pattern.bassNotes.length];
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(bassFreq, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isChorusBar ? 580 : 380, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.18);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(filter).connect(gain).connect(master);
    disconnectOnEnd(osc, filter, gain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  if (barStep === 0 || barStep === 8) {
    for (const freq of pattern.chordNotes[barIndex]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(gain).connect(master);
      disconnectOnEnd(osc, gain);
      osc.start(now);
      osc.stop(now + 0.68);
    }
  }

  const leadFreq = pattern.leadNotes[barStep];
  if (leadFreq && (isChorusBar || barStep % 4 === 0)) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(leadFreq, now);
    filter.type = 'lowpass';
    filter.frequency.value = 2600;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(filter).connect(gain).connect(master);
    disconnectOnEnd(osc, filter, gain);
    osc.start(now);
    osc.stop(now + 0.24);
  }
}
