/**
 * CompanionBus — Single shared renderer subscription to `window.terpsi.onCompanionChanged`
 * preventing duplicate ipcRenderer listeners across tabs and hooks.
 *
 * CALLING SPEC:
 *   subscribeCompanionChanged(listener: (area: CompanionChange) => void) -> () => void
 *   Side effects: Registers at most one IPC listener on window.terpsi.onCompanionChanged.
 */
import type { CompanionChange } from '../desktop';

type Listener = (area: CompanionChange) => void;

const listeners = new Set<Listener>();
let detachBridge: (() => void) | null = null;

export function subscribeCompanionChanged(listener: Listener): () => void {
  listeners.add(listener);
  if (!detachBridge && typeof window !== 'undefined' && window.terpsi?.onCompanionChanged) {
    detachBridge = window.terpsi.onCompanionChanged((area) => {
      for (const fn of [...listeners]) fn(area);
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && detachBridge) {
      detachBridge();
      detachBridge = null;
    }
  };
}
