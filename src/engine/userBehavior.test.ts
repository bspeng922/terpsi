import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBehaviorSummary,
  createEmptyBehaviorProfile,
  recordBehaviorEvent,
  removeHabitNote,
  sanitizeBehaviorProfile,
  upsertHabitNote,
} from './userBehavior';

test('recordBehaviorEvent tracks counts, active periods, music and avatars', () => {
  let profile = createEmptyBehaviorProfile();
  const nightTs = new Date(2026, 11, 6, 23, 30, 0).getTime();
  profile = recordBehaviorEvent(profile, 'pat', undefined, nightTs);
  profile = recordBehaviorEvent(profile, 'edge', 'right', nightTs);
  profile = recordBehaviorEvent(profile, 'music', 'Midnight Lyre', nightTs);
  profile = recordBehaviorEvent(profile, 'avatar', 'nova', nightTs);

  assert.equal(profile.interactions.pat, 1);
  assert.equal(profile.interactions.edge, 1);
  assert.equal(profile.activePeriods.lateNight, 4);
  assert.equal(profile.trackPlays['Midnight Lyre'], 1);
  assert.equal(profile.avatarChoices.nova, 1);

  const summary = buildBehaviorSummary(profile);
  assert.ok(summary.includes('Late Night'));
  assert.ok(summary.includes('Midnight Lyre'));
});

test('upsertHabitNote deduplicates and removeHabitNote deletes cleanly', () => {
  let profile = createEmptyBehaviorProfile();
  profile = upsertHabitNote(profile, 'preference', '喜欢 City Pop 音乐', 100);
  profile = upsertHabitNote(profile, 'habit', '习惯深夜写代码', 200);
  profile = upsertHabitNote(profile, 'preference', '喜欢 City Pop 音乐', 300);

  assert.equal(profile.habitNotes.length, 2);
  assert.equal(profile.habitNotes[0].updatedAt, 300);

  const sanitized = sanitizeBehaviorProfile(profile);
  assert.equal(sanitized.habitNotes.length, 2);

  profile = removeHabitNote(profile, profile.habitNotes[0].id);
  assert.equal(profile.habitNotes.length, 1);
});
