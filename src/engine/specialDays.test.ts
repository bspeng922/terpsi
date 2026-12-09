import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createReminderAt,
  formatReminderClock,
  parseLocalDateTimeString,
  resolveReminderTarget,
} from './reminderScheduler';
import { setAppLocale } from '../i18n';
import { detectSpecialOccasion, getLocalGreetingFallback } from './specialDays';

test('parseLocalDateTimeString and resolveReminderTarget handle tomorrow 9 AM accurately', () => {
  // Simulate 2026-12-06 15:56 local time
  const now = new Date(2026, 11, 6, 15, 56, 0, 0).getTime();
  setAppLocale('en');
  const tomorrowNine = resolveReminderTarget({ trigger_at: '2026-12-07 09:00' }, now);
  const expected = new Date(2026, 11, 7, 9, 0, 0, 0).getTime();
  assert.equal(tomorrowNine.triggerAt, expected);
  assert.equal(formatReminderClock(tomorrowNine.triggerAt, now), 'Tomorrow 09:00');
  setAppLocale('zh-CN');
  assert.equal(formatReminderClock(tomorrowNine.triggerAt, now), '明天 09:00');
  setAppLocale('en');

  // Clock-only time earlier than current time rolls to tomorrow automatically
  const clockOnly = parseLocalDateTimeString('09:00', now);
  assert.equal(clockOnly, expected);

  const item = createReminderAt('早起开会', tomorrowNine.triggerAt, now);
  assert.equal(item.triggerAt, expected);
});

test('detectSpecialOccasion recognizes holidays, custom dates, and weekend/night care', () => {
  setAppLocale('en');
  const xmas = detectSpecialOccasion(new Date(2026, 11, 25, 10, 0, 0));
  assert.equal(xmas?.id, 'christmas');
  assert.equal(xmas?.name, 'Christmas');

  setAppLocale('zh-CN');
  const xmasZh = detectSpecialOccasion(new Date(2026, 11, 25, 10, 0, 0));
  assert.equal(xmasZh?.name, '圣诞节');
  setAppLocale('en');

  const custom = detectSpecialOccasion(
    new Date(2026, 5, 15, 11, 0, 0),
    [{ id: 'bday', title: '我的生日', monthDay: '06-15' }],
  );
  assert.equal(custom?.type, 'custom');
  assert.ok(getLocalGreetingFallback(custom!, '星野').includes('星野'));

  const sunday = detectSpecialOccasion(new Date(2026, 11, 6, 15, 56, 0));
  assert.equal(sunday?.id, 'weekend_relax');
});
