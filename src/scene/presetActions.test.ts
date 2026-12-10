import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_POSES, PRESET_ACTIONS, danceComboPose } from './presetActions';
import { TRIPO_PRESET_ACTIONS } from './tripoActions';
import { ROUTINE_POSES } from './danceAnimator';

test('preset action catalog provides at least 66 unique valid actions', () => {
  assert.ok(
    PRESET_ACTIONS.length >= 66,
    `Expected at least 66 preset actions, got ${PRESET_ACTIONS.length}`,
  );
  const ids = new Set(PRESET_ACTIONS.map((item) => item.id));
  assert.equal(ids.size, PRESET_ACTIONS.length, 'Action IDs must be unique');

  const ctx = {
    p: 1.25,
    half: 0.625,
    bass: 0.4,
    mid: 0.3,
    high: 0.2,
    energy: 0.5,
    lookX: 0.1,
    lookY: -0.1,
  };
  for (const item of PRESET_ACTIONS) {
    assert.ok(item.label.trim().length > 0);
    const pose = ACTION_POSES[item.id](ctx);
    for (const [k, v] of Object.entries(pose)) {
      if (typeof v === 'number') {
        assert.ok(Number.isFinite(v), `Pose ${item.id}.${k} returned non-finite number`);
      }
    }
  }
});

test('the eight-beat combination shifts sides, turns, and repeats', () => {
  const poseAt = (beat: number) => danceComboPose({
    p: beat * Math.PI * 2, half: beat * Math.PI, bass: 0.4, mid: 0,
    high: 0, energy: 0.5, lookX: 0, lookY: 0,
  });
  assert.ok(poseAt(0).hipsX! < 0);
  assert.ok(poseAt(2).hipsX! > 0);
  assert.ok(poseAt(5).rootYaw! < poseAt(6).rootYaw!);
  assert.ok(Math.abs(poseAt(7.999).rootYaw! - Math.PI * 2) < 0.001);
  assert.deepEqual(poseAt(8), poseAt(0));
});

test('the funk routine alternates sides without accumulating displacement or joint angles', () => {
  const poseAt = (beat: number) => ROUTINE_POSES.chorus_funk({
    p: beat * Math.PI * 2, half: beat * Math.PI, bass: 0.8, mid: 0.6,
    high: 0.5, energy: 0.8, lookX: 0, lookY: 0,
  });
  assert.ok(poseAt(0.5).hipsX! > 0);
  assert.ok(poseAt(1.5).hipsX! < 0);
  for (const beat of [0.25, 0.5, 1.5, 1.75]) {
    const early = poseAt(beat);
    const later = poseAt(beat + 1024);
    for (const key of Object.keys(early) as (keyof typeof early)[]) {
      const a = early[key];
      const b = later[key];
      if (typeof a === 'number' && typeof b === 'number') {
        assert.ok(Math.abs(a - b) < 1e-9, `${key} changed as beats accumulated`);
      }
    }
  }
});

test('tripo-adapted preset actions produce finite joint targets across phases', () => {
  assert.equal(TRIPO_PRESET_ACTIONS.length, 27);
  for (const item of TRIPO_PRESET_ACTIONS) {
    assert.ok(PRESET_ACTIONS.some((p) => p.id === item.id), `${item.id} must be registered in PRESET_ACTIONS`);
    for (const p of [0, 0.75, 1.5, 3.1, 6.28]) {
      const pose = ACTION_POSES[item.id]({
        p, half: p * 0.5, bass: 0.5, mid: 0.4, high: 0.3, energy: 0.6, lookX: 0, lookY: 0,
      });
      for (const [k, v] of Object.entries(pose)) {
        if (typeof v === 'number') {
          assert.ok(Number.isFinite(v), `${item.id}.${k} returned non-finite at p=${p}`);
        }
      }
    }
  }
});
