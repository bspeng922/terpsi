/**
 * EmbeddedClipStore — Lightweight external store syncing the active custom avatar's
 * embedded full-skeleton animation list and play/stop callbacks to UI components.
 *
 * CALLING SPEC:
 *   publishEmbeddedClips(clips, onPlay, onStop) -> void
 *   useEmbeddedClips() -> { clips: readonly EmbeddedClipInfo[], play: (index: number) => void, stop: () => void }
 *   Side effects: Notifies subscribed React components when the mounted avatar's embedded clips change.
 */
import { useSyncExternalStore } from 'react';
import type { EmbeddedClipInfo } from './embeddedMotion';

interface EmbeddedClipsSnapshot {
  clips: readonly EmbeddedClipInfo[];
  play: (index: number) => void;
  stop: () => void;
}

const noop = () => {};
let snapshot: EmbeddedClipsSnapshot = { clips: [], play: noop, stop: noop };
const listeners = new Set<() => void>();

export function publishEmbeddedClips(
  clips: readonly EmbeddedClipInfo[],
  play: (index: number) => void = noop,
  stop: () => void = noop,
): void {
  snapshot = { clips, play, stop };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useEmbeddedClips(): EmbeddedClipsSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
