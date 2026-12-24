/**
 * musicTelemetry — Lightweight external pub/sub store pushing high-frequency audio analysis
 * and dance telemetry frames to panel visualizers without triggering root React re-renders.
 *
 * CALLING SPEC:
 *   IDLE_AUDIO_FRAME: AudioAnalysisFrame
 *   createMusicTelemetryStore() -> { getSnapshot, getPlayback, subscribe, publish }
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

function playbackStatus(audio: AudioAnalysisFrame, dance: DanceState) {
  return { isPlaying: audio.isPlaying, bpm: audio.bpm, stage: dance.stage, routine: dance.routine, timeScale: dance.timeScale };
}

export function createMusicTelemetryStore() {
  let snapshot = { audioFrame: IDLE_AUDIO_FRAME, danceState: createInitialDanceState() };
  let playback = playbackStatus(snapshot.audioFrame, snapshot.danceState);
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    getPlayback: () => playback,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish(audio: AudioAnalysisFrame, dance: DanceState) {
      snapshot = { audioFrame: audio, danceState: dance };
      // React compares snapshots by identity. Changes in level alone only
      // need to update the three meters, even while the music tab is open.
      if (playback.isPlaying !== audio.isPlaying || playback.bpm !== audio.bpm || playback.stage !== dance.stage
        || playback.routine !== dance.routine || playback.timeScale !== dance.timeScale) {
        playback = playbackStatus(audio, dance);
      }
      for (const listener of listeners) listener();
    },
  };
}
