/**
 * useUserBehavior — Persists interaction behavior stats, habit notes, and AI habit analysis.
 *
 * CALLING SPEC:
 *   const behavior = useUserBehavior();
 *   behavior.recordEvent(type, detail?)
 *   behavior.addHabitNote(category, text)
 *   behavior.deleteHabitNote(id)
 *   behavior.applyAnalysis(summary, insights)
 *   behavior.clearMemory()
 *   Side effects: Reads and writes localStorage under BEHAVIOR_STORAGE_KEY.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  createEmptyBehaviorProfile,
  loadBehaviorProfile,
  recordBehaviorEvent,
  removeHabitNote,
  saveBehaviorProfile,
  upsertHabitNote,
  type BehaviorEventType,
  type HabitCategory,
  type UserBehaviorProfile,
} from '../engine/userBehavior';

export function useUserBehavior() {
  const [profile, setProfile] = useState<UserBehaviorProfile>(() => loadBehaviorProfile());

  useEffect(() => {
    saveBehaviorProfile(profile);
  }, [profile]);

  const recordEvent = useCallback((type: BehaviorEventType, detail?: string) => {
    setProfile((current) => recordBehaviorEvent(current, type, detail));
  }, []);

  const addHabitNote = useCallback((category: HabitCategory, text: string) => {
    setProfile((current) => upsertHabitNote(current, category, text));
  }, []);

  const deleteHabitNote = useCallback((id: string) => {
    setProfile((current) => removeHabitNote(current, id));
  }, []);

  const applyAnalysis = useCallback(
    (summary: string, insights: Array<{ category: HabitCategory; note: string }>) => {
      const now = Date.now();
      setProfile((current) => {
        let next: UserBehaviorProfile = {
          ...current,
          lastAnalysis: summary ? { summary, analyzedAt: now } : current.lastAnalysis,
        };
        for (const item of insights) {
          next = upsertHabitNote(next, item.category, item.note, now);
        }
        return next;
      });
    },
    [],
  );

  const clearMemory = useCallback(() => {
    setProfile(createEmptyBehaviorProfile());
  }, []);

  return {
    profile,
    recordEvent,
    addHabitNote,
    deleteHabitNote,
    applyAnalysis,
    clearMemory,
  } as const;
}
