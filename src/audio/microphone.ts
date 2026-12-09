/**
 * MicrophoneArbiter — Priority-based microphone lease manager.
 * Enforces priority order: realtime (3) > voice (2) > music (1) > wake (0).
 * Higher-priority callers preempt lower-priority holders cleanly.
 *
 * CALLING SPEC:
 *   getMicrophoneOwner() -> MicrophoneOwner | null
 *   subscribeMicrophone(listener) -> () => void
 *   claimMicrophone(owner, onCancel) -> MicrophoneLease
 *   cancelMicrophone() -> void
 *   Side effects: Manages browser MediaStream tracks and notifies subscribers.
 */
import { translateText } from '../i18n';

type MicrophoneOwner = 'wake' | 'voice' | 'realtime' | 'music';

const PRIORITY: Record<MicrophoneOwner, number> = {
  wake: 0,
  music: 1,
  voice: 2,
  realtime: 3,
};

let active: MicrophoneLease | null = null;
let waiting = Promise.resolve();
const listeners = new Set<() => void>();

function publish() {
  for (const listener of listeners) listener();
}

export function getMicrophoneOwner() {
  return active?.owner ?? null;
}

export function subscribeMicrophone(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export interface MicrophoneLease {
  owner: MicrophoneOwner;
  open: (audio: boolean | MediaTrackConstraints) => Promise<MediaStream | null>;
  release: () => void;
  cancel: () => void;
}

export function claimMicrophone(owner: MicrophoneOwner, onCancel: () => void): MicrophoneLease {
  if (active && PRIORITY[owner] <= PRIORITY[active.owner]) {
    throw new Error(translateText('The microphone is currently in use by another skill.'));
  }
  let stream: MediaStream | undefined;
  let request: Promise<MediaStream | null> | undefined;
  const lease: MicrophoneLease = {
    owner,
    open(audio) {
      request ??= waiting.then(async () => {
        if (active !== lease) return null;
        const media = await navigator.mediaDevices.getUserMedia({ audio });
        if (active !== lease) {
          media.getTracks().forEach((track) => track.stop());
          return null;
        }
        stream = media;
        return media;
      });
      waiting = request.then(() => {}, () => {});
      return request;
    },
    release() {
      stream?.getTracks().forEach((track) => track.stop());
      stream = undefined;
      if (active === lease) {
        active = null;
        publish();
      }
    },
    cancel() {
      lease.release();
      onCancel();
    },
  };
  const previous = active;
  active = lease;
  previous?.cancel();
  publish();
  return lease;
}

export function cancelMicrophone() {
  active?.cancel();
}
