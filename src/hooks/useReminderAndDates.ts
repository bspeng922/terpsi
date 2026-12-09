/**
 * useReminderAndDates — Manages reminder lifecycle callbacks, special-date CRUD,
 * and preference reset notifications for the desktop pet.
 *
 * CALLING SPEC:
 *   const {
 *     onRemindersDue, handleAddReminder, handleDeleteReminder, handleTriggerTestReminder,
 *     handleAddSpecialDate, handleRemoveSpecialDate, handleResetPreferences,
 *   } = useReminderAndDates(options);
 *   Side effects: Updates user preferences, plays chime, triggers stage actions and speech bubbles.
 */
import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { TerpsiMusicEngine } from '../audio/musicEngine';
import { createReminder, markRemindersTriggered } from '../engine/reminderScheduler';
import { translateText } from '../i18n';
import type { TerpsiStageHandle } from '../scene/TerpsiStage';
import type { Preferences } from '../state/preferences';
import type { ReminderItem, SkillEvent, SpecialDateItem } from '../types/terpsi';

export interface UseReminderAndDatesOptions {
  petName: string;
  remindersEnabled: boolean;
  inVoiceCall: boolean;
  musicEngine: TerpsiMusicEngine;
  stageRef: MutableRefObject<TerpsiStageHandle | null>;
  setEcoMode: Dispatch<SetStateAction<boolean>>;
  update: (patch: Partial<Preferences> | ((current: Preferences) => Partial<Preferences>)) => void;
  reset: () => void;
  updateReminders: (updater: (current: ReminderItem[]) => ReminderItem[]) => void;
  showBubble: (text: string, source?: 'chat' | 'chatter' | 'notice' | 'reminder' | 'error') => void;
  showNoticeBubble: (text: string) => void;
  speakReply: (text: string) => Promise<void>;
  dispatchSkillEvent: (event: SkillEvent) => void;
}

export function useReminderAndDates({
  petName,
  remindersEnabled,
  inVoiceCall,
  musicEngine,
  stageRef,
  setEcoMode,
  update,
  reset,
  updateReminders,
  showBubble,
  showNoticeBubble,
  speakReply,
  dispatchSkillEvent,
}: UseReminderAndDatesOptions) {
  const onRemindersDue = useCallback((due: ReminderItem[]) => {
    const dueIds = new Set(due.map((reminder) => reminder.id));
    updateReminders((current) => markRemindersTriggered(current, dueIds));
    setEcoMode(false);
    if (!inVoiceCall) musicEngine.playReminderChime();
    stageRef.current?.triggerAction('knock_screen', 'excited', 4.5);
    const titles = due.map(({ title }) => `"${title}"`).join(', ');
    const alertText = translateText('{name} reminder: {titles}!', { name: petName, titles });
    showBubble(alertText, 'reminder');
    void speakReply(alertText);
    dispatchSkillEvent({ type: 'reminder-due', count: due.length });
  }, [dispatchSkillEvent, inVoiceCall, musicEngine, petName, setEcoMode, showBubble, speakReply, stageRef, updateReminders]);

  const handleAddReminder = useCallback(
    (title: string, delaySeconds: number) => {
      if (!remindersEnabled) return;
      const item = createReminder(title, delaySeconds);
      updateReminders((current) => [item, ...current]);
      stageRef.current?.triggerAction('cheer', 'happy', 1.8);
      showNoticeBubble(translateText('Got "{title}" noted! I will remind you in {seconds}s.', { title: item.title, seconds: delaySeconds }));
    },
    [remindersEnabled, showNoticeBubble, stageRef, updateReminders],
  );

  const handleDeleteReminder = useCallback((id: string) => {
    updateReminders((current) => current.filter((reminder) => reminder.id !== id));
  }, [updateReminders]);

  const handleTriggerTestReminder = useCallback(() => {
    if (!remindersEnabled) return;
    setEcoMode(false);
    musicEngine.playReminderChime();
    stageRef.current?.triggerAction('knock_screen', 'excited', 4.2);
    showBubble(translateText('Knock knock! Product review starts in 5 minutes—have your notes ready!'), 'reminder');
  }, [musicEngine, remindersEnabled, setEcoMode, showBubble, stageRef]);

  const handleResetPreferences = useCallback(() => {
    reset();
    setEcoMode(false);
    showNoticeBubble(translateText('Restored default preferences.'));
  }, [reset, setEcoMode, showNoticeBubble]);

  const handleAddSpecialDate = useCallback(
    (title: string, monthDay: string) => {
      const cleanTitle = title.trim();
      const cleanDate = monthDay.trim();
      if (!cleanTitle || !/^\d{2}-\d{2}$/.test(cleanDate)) return;
      const item: SpecialDateItem = {
        id: `date-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        monthDay: cleanDate,
      };
      update((current) => ({
        customSpecialDates: [...current.customSpecialDates, item].slice(0, 24),
      }));
    },
    [update],
  );

  const handleRemoveSpecialDate = useCallback(
    (id: string) => {
      update((current) => ({
        customSpecialDates: current.customSpecialDates.filter((item) => item.id !== id),
      }));
    },
    [update],
  );

  return {
    onRemindersDue,
    handleAddReminder,
    handleDeleteReminder,
    handleTriggerTestReminder,
    handleAddSpecialDate,
    handleRemoveSpecialDate,
    handleResetPreferences,
  } as const;
}
