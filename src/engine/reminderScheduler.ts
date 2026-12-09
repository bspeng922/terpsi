import { getAppLocale, translateText } from '../i18n';
import type { ReminderItem } from '../types/terpsi';

export function createReminder(
  title: string,
  delaySeconds: number,
  now: number = Date.now(),
): ReminderItem {
  const cleanTitle = title.trim() || translateText('Scheduled Reminder');
  const clampedDelay = Math.max(1, Math.min(delaySeconds, 86400 * 365));
  return {
    id: `rem_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    createdAt: now,
    triggerAt: now + clampedDelay * 1000,
    triggered: false,
    dismissed: false,
  };
}

export function createReminderAt(
  title: string,
  triggerAt: number,
  now: number = Date.now(),
): ReminderItem {
  const cleanTitle = title.trim() || translateText('Scheduled Reminder');
  const minAt = now + 3000;
  const maxAt = now + 86400 * 365 * 1000;
  const clampedAt = Math.round(Math.max(minAt, Math.min(triggerAt, maxAt)));
  return {
    id: `rem_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    createdAt: now,
    triggerAt: clampedAt,
    triggered: false,
    dismissed: false,
  };
}

export function parseLocalDateTimeString(raw: string, now: number = Date.now()): number | null {
  const text = raw.trim();
  if (!text) return null;

  // Explicit timezone offset or UTC Z -> native ISO parse
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Local YYYY-MM-DD[T ]HH:mm(:ss)?
  const fullMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(text);
  if (fullMatch) {
    const year = Number(fullMatch[1]);
    const month = Number(fullMatch[2]);
    const day = Number(fullMatch[3]);
    const hour = fullMatch[4] !== undefined ? Number(fullMatch[4]) : 9;
    const minute = fullMatch[5] !== undefined ? Number(fullMatch[5]) : 0;
    const second = fullMatch[6] !== undefined ? Number(fullMatch[6]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
    const d = new Date(0);
    d.setFullYear(year, month - 1, day);
    d.setHours(hour, minute, second, 0);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day || d.getHours() !== hour || d.getMinutes() !== minute) return null;
    return d.getTime();
  }

  // Clock time only: HH:mm(:ss)? -> today or tomorrow if already passed
  const timeMatch = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(text);
  if (timeMatch) {
    const hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2]);
    const second = timeMatch[3] !== undefined ? Number(timeMatch[3]) : 0;
    if (hour > 23 || minute > 59 || second > 59) return null;
    const base = new Date(now);
    const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, second, 0);
    if (candidate.getTime() <= now) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.getTime();
  }

  return null;
}

export function resolveReminderTarget(
  args: { trigger_at?: unknown; delay_seconds?: unknown },
  now: number = Date.now(),
): { triggerAt: number; delaySeconds: number } {
  if (typeof args.trigger_at === 'string' && args.trigger_at.trim()) {
    const parsed = parseLocalDateTimeString(args.trigger_at, now);
    if (parsed === null || parsed <= now) throw new Error(translateText('Please specify a valid future time for the reminder.'));
    const clampedAt = Math.max(now + 3000, parsed);
    return {
      triggerAt: clampedAt,
      delaySeconds: Math.max(3, Math.round((clampedAt - now) / 1000)),
    };
  }
  const delay = Number(args.delay_seconds);
  const delaySeconds = Math.max(3, Number.isFinite(delay) && delay > 0 ? delay : 60);
  return {
    triggerAt: now + delaySeconds * 1000,
    delaySeconds,
  };
}

export function formatReminderClock(triggerAt: number, now: number = Date.now()): string {
  const target = new Date(triggerAt);
  const current = new Date(now);
  const hh = String(target.getHours()).padStart(2, '0');
  const mm = String(target.getMinutes()).padStart(2, '0');

  const todayStart = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const dayDiff = Math.round((targetStart - todayStart) / 86400_000);

  if (dayDiff === 0) return translateText('Today {time}', { time: `${hh}:${mm}` });
  if (dayDiff === 1) return translateText('Tomorrow {time}', { time: `${hh}:${mm}` });
  if (dayDiff === 2) return translateText('In 2 days {time}', { time: `${hh}:${mm}` });
  const datePart = new Intl.DateTimeFormat(getAppLocale(), { month: 'short', day: 'numeric' }).format(target);
  return `${datePart} ${hh}:${mm}`;
}

export function findDueReminders(reminders: ReminderItem[], now: number): ReminderItem[] {
  return reminders.filter((r) => !r.triggered && !r.dismissed && now >= r.triggerAt);
}

export function markRemindersTriggered(
  reminders: ReminderItem[],
  dueIds: Set<string>,
): ReminderItem[] {
  return reminders.map((r) => (dueIds.has(r.id) ? { ...r, triggered: true } : r));
}

export function formatRemainingTime(triggerAt: number, now: number): string {
  const diffSec = Math.max(0, Math.ceil((triggerAt - now) / 1000));
  if (diffSec === 0) return translateText('Due now');
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
