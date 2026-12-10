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
  const message = executeBuiltinTool('create_reminder', { title: '  Drink water  ', delay_seconds: 1 }, runtime) as string;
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

  assert.match(executeBuiltinTool('list_reminders', {}, runtime) as string, /Product Review/);
  assert.doesNotMatch(executeBuiltinTool('list_reminders', {}, runtime) as string, /Completed/);

  assert.match(executeBuiltinTool('delete_reminder', { title_keyword: 'Review' }, runtime) as string, /Canceled reminder/);
  assert.equal(getReminders().some((reminder) => reminder.title === 'Product Review'), false);
  assert.match(executeBuiltinTool('delete_reminder', { title_keyword: 'Missing' }, runtime) as string, /No pending reminder/);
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
    assert.match(executeBuiltinTool('control_music', { action: 'pause' }, runtime) as string, expected);
  }
});

test('control_music switches tracks and reports the new track', () => {
  setAppLocale('en');
  const { runtime, events } = makeRuntime();
  const message = executeBuiltinTool('control_music', { action: 'switch_track', track_id: 'midnight-lyre' }, runtime) as string;
  assert.match(message, /Midnight Lyre/);
  assert.ok(events.includes('track:midnight-lyre'));
});

test('avatar and dance handlers validate their enum inputs', () => {
  setAppLocale('en');
  const valid = makeRuntime();
  assert.match(executeBuiltinTool('switch_avatar', { avatar_id: 'shibahu' }, valid.runtime) as string, /SHIBAHU/);
  assert.match(executeBuiltinTool('switch_avatar', { avatar_id: 'nanally' }, valid.runtime) as string, /NANALLY/);
  assert.deepEqual(valid.events, ['avatar:shibahu', 'avatar:nanally']);

  const invalid = makeRuntime();
  assert.match(executeBuiltinTool('switch_avatar', { avatar_id: 'someone-else' }, invalid.runtime) as string, /Kept the current avatar/);
  assert.equal(invalid.events.length, 0);

  assert.match(executeBuiltinTool('trigger_dance_move', { move: 'spin' }, valid.runtime) as string, /Performing the move/);
  assert.ok(valid.events.includes('action:spin:excited:2.6'));
  assert.match(executeBuiltinTool('trigger_dance_move', { move: 'heart_hands' }, valid.runtime) as string, /Performing the move/);
  assert.match(executeBuiltinTool('trigger_dance_move', { move: 'moonwalk' }, valid.runtime) as string, /not choreographed/);
});

test('perform_custom_motion routes saved clips and natural-language descriptions', async () => {
  setAppLocale('en');
  const calls: Array<{ motionId?: string; description?: string }> = [];
  const { runtime } = makeRuntime({
    performCustomMotion: async (req) => {
      calls.push(req);
      return `Performing ${req.motionId ?? req.description}`;
    },
  });
  const byId = await executeBuiltinTool('perform_custom_motion', { motion_id: 'motion-1' }, runtime);
  const byDesc = await executeBuiltinTool('perform_custom_motion', { custom_description: '举手转圈比耶' }, runtime);
  assert.equal(byId, 'Performing motion-1');
  assert.equal(byDesc, 'Performing 举手转圈比耶');
  assert.deepEqual(calls, [{ motionId: 'motion-1' }, { description: '举手转圈比耶' }]);
});

test('unknown tools and runtime failures degrade to readable messages', () => {
  setAppLocale('en');
  const { runtime } = makeRuntime();
  assert.match(executeBuiltinTool('self_destruct', {}, runtime) as string, /unavailable/);

  const broken = makeRuntime({
    addReminder: () => { throw new Error('Disk full'); },
  });
  assert.match(
    executeBuiltinTool('create_reminder', { title: 'Test', delay_seconds: 5 }, broken.runtime) as string,
    /failed: Disk full/,
  );
});

test('chat settings apply only validated preference values as a single patch', () => {
  setAppLocale('en');
  const { runtime, events } = makeRuntime();
  assert.match(executeBuiltinTool('update_companion_settings', {
    name: ' Starlight ', scale: 1.2, quiet_companion: true, roam_enabled: false,
  }, runtime) as string, /renamed to "Starlight".*size set to 120%.*enabled Quiet Companion.*disabled Desktop Roaming/);
  assert.deepEqual(events, ['settings:{"petName":"Starlight","petScale":1.2,"quietCompanion":true,"roamEnabled":false}']);
  assert.match(executeBuiltinTool('update_companion_settings', { name: 'Lan', safetyMode: false }, runtime) as string, /failed/);
  assert.match(executeBuiltinTool('update_companion_settings', { scale: 120 }, runtime) as string, /failed/);
  assert.match(executeBuiltinTool('update_companion_settings', {}, runtime) as string, /failed/);
  assert.equal(events.length, 1);
});
