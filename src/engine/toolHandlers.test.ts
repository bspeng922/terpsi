import test from 'node:test';
import assert from 'node:assert/strict';
import { executeBuiltinTool, type BuiltinToolRuntime } from './toolHandlers';
import { setAppLocale } from '../i18n';
import { createReminder } from './reminderScheduler';
import type { AudioSourceMode, ReminderItem, TrackInfo } from '../types/terpsi';

const TRACK: TrackInfo = {
  id: 'midnight-lyre',
  title: 'Midnight Lyre',
  artist: 'Terpsi Studio Ensemble',
  genre: 'City Pop',
  bpm: 118,
  energyProfile: 'mid',
  accentColor: '#e2b46a',
  durationSec: 180,
};

function makeRuntime(overrides: Partial<BuiltinToolRuntime> = {}) {
  const events: string[] = [];
  let reminders: ReminderItem[] = [];
  const runtime: BuiltinToolRuntime = {
    now: 1_000_000,
    get reminders() { return reminders; },
    addReminder: (item) => { reminders = [item, ...reminders]; events.push(`add:${item.title}`); },
    removeReminder: (id) => { reminders = reminders.filter((reminder) => reminder.id !== id); events.push(`remove:${id}`); },
    updateCompanionSettings: (patch) => events.push(`settings:${JSON.stringify(patch)}`),
    music: {
      mode: 'synth' as AudioSourceMode,
      pause: () => events.push('pause'),
      play: () => events.push('play'),
      selectTrack: (trackId) => { events.push(`track:${trackId}`); return TRACK; },
      getTrack: () => TRACK,
    },
    switchAvatar: (id) => events.push(`avatar:${id}`),
    triggerAction: (action, emotion, seconds) => events.push(`action:${action}:${emotion}:${seconds}`),
    ...overrides,
  };
  return { runtime, events, getReminders: () => reminders };
}

test('create_reminder clamps delay, stores the reminder and celebrates', () => {
  setAppLocale('en');
  const { runtime, events, getReminders } = makeRuntime();
  const message = executeBuiltinTool('create_reminder', { title: '  Drink water  ', delay_seconds: 1 }, runtime);
  assert.match(message, /Reminder set/);
  assert.equal(getReminders().length, 1);
  assert.equal(getReminders()[0].title, 'Drink water');
  assert.equal(getReminders()[0].triggerAt, 1_003_000);
  assert.ok(events.includes('action:cheer:happy:2.2'));
});

test('list and delete operate on active reminders only', () => {
  setAppLocale('en');
  const done = { ...createReminder('Completed', 10, 1_000_000), triggered: true };
  const active = createReminder('Product Review', 60, 1_000_000);
  const { runtime, getReminders } = makeRuntime();
  runtime.addReminder(active);
  runtime.addReminder(done);

  assert.match(executeBuiltinTool('list_reminders', {}, runtime), /Product Review/);
  assert.doesNotMatch(executeBuiltinTool('list_reminders', {}, runtime), /Completed/);

  assert.match(executeBuiltinTool('delete_reminder', { title_keyword: 'Review' }, runtime), /Canceled reminder/);
  assert.equal(getReminders().some((reminder) => reminder.title === 'Product Review'), false);
  assert.match(executeBuiltinTool('delete_reminder', { title_keyword: 'Missing' }, runtime), /No pending reminder/);
});

test('control_music reports the source that was paused', () => {
  setAppLocale('en');
  for (const [mode, expected] of [
    ['system', /System audio/],
    ['mic', /microphone/i],
    ['synth', /Music paused/],
  ] as const) {
    const { runtime, events } = makeRuntime({
      music: {
        mode,
        pause: () => events.push('pause'),
        play: () => events.push('play'),
        selectTrack: () => TRACK,
        getTrack: () => TRACK,
      } as BuiltinToolRuntime['music'],
    });
    assert.match(executeBuiltinTool('control_music', { action: 'pause' }, runtime), expected);
  }
});

test('control_music switches tracks and reports the new track', () => {
  setAppLocale('en');
  const { runtime, events } = makeRuntime();
  const message = executeBuiltinTool('control_music', { action: 'switch_track', track_id: 'midnight-lyre' }, runtime);
  assert.match(message, /Midnight Lyre/);
  assert.ok(events.includes('track:midnight-lyre'));
});

test('avatar and dance handlers validate their enum inputs', () => {
  setAppLocale('en');
  const valid = makeRuntime();
  assert.match(executeBuiltinTool('switch_avatar', { avatar_id: 'shibahu' }, valid.runtime), /SHIBAHU/);
  assert.match(executeBuiltinTool('switch_avatar', { avatar_id: 'nanally' }, valid.runtime), /NANALLY/);
  assert.deepEqual(valid.events, ['avatar:shibahu', 'avatar:nanally']);

  const invalid = makeRuntime();
  assert.match(executeBuiltinTool('switch_avatar', { avatar_id: 'someone-else' }, invalid.runtime), /Kept the current avatar/);
  assert.equal(invalid.events.length, 0);

  assert.match(executeBuiltinTool('trigger_dance_move', { move: 'spin' }, valid.runtime), /Performing the move/);
  assert.ok(valid.events.includes('action:spin:excited:2.6'));
  assert.match(executeBuiltinTool('trigger_dance_move', { move: 'moonwalk' }, valid.runtime), /not choreographed/);
});

test('unknown tools and runtime failures degrade to readable messages', () => {
  setAppLocale('en');
  const { runtime } = makeRuntime();
  assert.match(executeBuiltinTool('self_destruct', {}, runtime), /unavailable/);

  const broken = makeRuntime({
    addReminder: () => { throw new Error('Disk full'); },
  });
  assert.match(
    executeBuiltinTool('create_reminder', { title: 'Test', delay_seconds: 5 }, broken.runtime),
    /failed: Disk full/,
  );
});

test('chat settings apply only validated preference values as a single patch', () => {
  setAppLocale('en');
  const { runtime, events } = makeRuntime();
  assert.match(executeBuiltinTool('update_companion_settings', {
    name: ' Starlight ', scale: 1.2, quiet_companion: true, roam_enabled: false,
  }, runtime), /renamed to "Starlight".*size set to 120%.*enabled Quiet Companion.*disabled Desktop Roaming/);
  assert.deepEqual(events, ['settings:{"petName":"Starlight","petScale":1.2,"quietCompanion":true,"roamEnabled":false}']);
  assert.match(executeBuiltinTool('update_companion_settings', { name: 'Lan', safetyMode: false }, runtime), /failed/);
  assert.match(executeBuiltinTool('update_companion_settings', { scale: 120 }, runtime), /failed/);
  assert.match(executeBuiltinTool('update_companion_settings', {}, runtime), /failed/);
  assert.equal(events.length, 1);
});
