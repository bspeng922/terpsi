import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
  sanitizePreferences,
  type Preferences,
} from './preferences';

export type PreferenceUpdate =
  | Partial<Preferences>
  | ((current: Preferences) => Partial<Preferences>);

/**
 * Coalesce slider changes and flush pending preferences when the renderer closes.
 */
export function usePreferences() {
  const [preferences, setPreferences] = useState<Preferences>(() => loadPreferences());
  const pending = useRef<Preferences | null>(null);
  const writeTimer = useRef(0);

  const flush = useCallback(() => {
    window.clearTimeout(writeTimer.current);
    writeTimer.current = 0;
    const next = pending.current;
    if (next && !savePreferences(next)) return false;
    pending.current = null;
    return true;
  }, []);

  useEffect(() => {
    pending.current = preferences;
    if (!writeTimer.current) writeTimer.current = window.setTimeout(flush, 32);
  }, [flush, preferences]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const update = useCallback((change: PreferenceUpdate) => {
    setPreferences((current) => {
      const patch = typeof change === 'function' ? change(current) : change;
      const next = sanitizePreferences(patch, current);
      return (Object.keys(next) as Array<keyof Preferences>).every((key) => next[key] === current[key]) ? current : next;
    });
  }, []);

  const reset = useCallback(() => {
    setPreferences(sanitizePreferences(DEFAULT_PREFERENCES));
  }, []);

  return { preferences, update, reset, flush } as const;
}
