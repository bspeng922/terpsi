import { useEffect, useRef } from 'react';
import type { DesktopBridge } from '../desktop';
import { findDueReminders } from '../engine/reminderScheduler';
import { translateText } from '../i18n';
import type { ReminderItem } from '../types/terpsi';

const STRETCH_INTERVAL_MS = 45 * 60_000;
const BREAK_IDLE_SECONDS = 90;
const IDLE_SAMPLE_INTERVAL_MS = 15_000;

interface CompanionSkillOptions {
  bridge: DesktopBridge;
  reminders: ReminderItem[];
  remindersEnabled: boolean;
  hourlyEnabled: boolean;
  stretchEnabled: boolean;
  quiet: boolean;
  onRemindersDue: (due: ReminderItem[]) => void;
  onCompanionNotice: (kind: 'hourly' | 'stretch', text: string) => void;
}

export function useCompanionSkills({
  bridge, reminders, remindersEnabled, hourlyEnabled, stretchEnabled, quiet, onRemindersDue, onCompanionNotice,
}: CompanionSkillOptions) {
  const notify = useRef(onCompanionNotice);
  notify.current = onCompanionNotice;
  const deliverReminders = useRef(onRemindersDue);
  deliverReminders.current = onRemindersDue;
  const quietRef = useRef(quiet);
  quietRef.current = quiet;
  // Preserve sit-duration tracking across music/voice quiet toggles instead of wiping to 0
  const activeSinceRef = useRef(0);
  const lastCheckRef = useRef(0);

  useEffect(() => {
    if (!remindersEnabled) return;
    let pending = reminders.filter((reminder) => !reminder.triggered && !reminder.dismissed);
    if (!pending.length) return;
    let timer: number;
    function checkReminders() {
      window.clearTimeout(timer);
      const now = Date.now();
      const due = findDueReminders(pending, now);
      if (due.length) {
        pending = pending.filter((reminder) => reminder.triggerAt > now);
        deliverReminders.current(due);
      }
      if (!pending.length) return;
      const next = pending.reduce((earliest, reminder) => Math.min(earliest, reminder.triggerAt), Infinity);
      timer = window.setTimeout(checkReminders, Math.max(50, Math.min(next - now, 60_000)));
    }
    const unsubscribeResume = bridge.onResume(checkReminders);
    checkReminders();
    return () => {
      unsubscribeResume();
      window.clearTimeout(timer);
    };
  }, [bridge, reminders, remindersEnabled]);

  useEffect(() => {
    if (!hourlyEnabled) return;
    const hourStart = (time: Date) => time.getTime()
      - time.getMinutes() * 60_000 - time.getSeconds() * 1000 - time.getMilliseconds();
    let lastHour = hourStart(new Date());
    let timer: number;
    function checkHour() {
      window.clearTimeout(timer);
      const time = new Date();
      const hour = hourStart(time);
      if (hour !== lastHour && time.getMinutes() === 0 && !quietRef.current) {
        const hourNum = time.getHours();
        const lines = [
          translateText('Ding dong, it is {hour}:00 now.', { hour: hourNum }),
          translateText('Quick chime: it is {hour}:00.', { hour: hourNum }),
          translateText('It is {hour}:00 now. Remember to take a breather soon.', { hour: hourNum }),
        ];
        notify.current('hourly', lines[hourNum % lines.length]);
      }
      lastHour = hour;
      // Add 200ms margin to prevent 1ms early-firing timer spin loops
      const nextDelay = Math.max(1000, hour + 60 * 60_000 - time.getTime() + 200);
      timer = window.setTimeout(checkHour, nextDelay);
    }
    const unsubscribeResume = bridge.onResume(checkHour);
    checkHour();
    return () => {
      unsubscribeResume();
      window.clearTimeout(timer);
    };
  }, [bridge, hourlyEnabled]);

  useEffect(() => {
    if (!stretchEnabled) {
      activeSinceRef.current = 0;
      lastCheckRef.current = 0;
      return;
    }
    let disposed = false;
    let timer: number;
    async function sampleIdleTime() {
      try {
        const idle = await bridge.getSystemIdleSeconds();
        if (disposed) return;
        const time = Date.now();
        if (idle >= BREAK_IDLE_SECONDS || activeSinceRef.current === 0 || time - lastCheckRef.current > BREAK_IDLE_SECONDS * 1000) {
          activeSinceRef.current = time;
        }
        lastCheckRef.current = time;
        if (time - activeSinceRef.current < STRETCH_INTERVAL_MS || quietRef.current) return;
        activeSinceRef.current = time;
        notify.current('stretch', translateText('You have been sitting for a while. How about standing up to stretch and grab some water?'));
      } catch {
        activeSinceRef.current = 0;
        lastCheckRef.current = 0;
      } finally {
        if (!disposed) timer = window.setTimeout(() => void sampleIdleTime(), IDLE_SAMPLE_INTERVAL_MS);
      }
    }
    void sampleIdleTime();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [bridge, stretchEnabled]);
}
