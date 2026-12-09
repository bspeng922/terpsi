/**
 * musicTelemetry — Lightweight external pub/sub store pushing high-frequency audio analysis
 * and dance telemetry frames to panel visualizers without triggering root React re-renders.
 *
 * CALLING SPEC:
 *   IDLE_AUDIO_FRAME: AudioAnalysisFrame
 *   createMusicTelemetryStore() -> { getSnapshot, subscribe, publish }
 *   Side effects: None (in-memory listener set).
 */
import { createInitialDanceState } from '../engine/danceStateMachine';
import type { AudioAnalysisFrame, DanceState } from '../types/terpsi';

export const IDLE_AUDIO_FRAME: AudioAnalysisFrame = {
  isPlaying: false,
  bass: 0,
  mid: 0,
  high: 0,
  rms: 0,
  bpm: 118,
  isBeat: false,
  beatPhase: 0,
  energyLevel: 'low',
  bins: [],
};

export function createMusicTelemetryStore() {
  let snapshot = { audioFrame: IDLE_AUDIO_FRAME, danceState: createInitialDanceState() };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish(audio: AudioAnalysisFrame, dance: DanceState) {
      snapshot = { audioFrame: audio, danceState: dance };
      for (const listener of listeners) listener();
    },
  };
}
