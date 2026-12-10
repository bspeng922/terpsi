import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { sanitizeGeneratedChoreography, sanitizeGeneratedMotion } from './ai-motion.mjs';
import { createMotionStore } from './motion-store.mjs';

test('sanitizeGeneratedMotion parses fenced JSON, clamps bounds, and rejects invalid inputs', () => {
  const raw = '```json\n' + JSON.stringify({
    name: '星光旋转',
    duration: 99,
    keyframes: [
      { at: 0, rightArmZ: -9.5, leftHandPose: 'heart', emotion: 'excited' },
      { at: 0.5, rootYaw: 6.28, hipsYOffset: 0.9, rightHandPose: 'invalid_pose' },
      { at: 1, rightArmZ: -0.25, emotion: 'happy' },
    ],
  }) + '\n```';
  const clip = sanitizeGeneratedMotion(raw, '举手转圈');
  assert.equal(clip.format, 'ai');
  assert.equal(clip.name, '星光旋转');
  assert.equal(clip.duration, 16);
  assert.equal(clip.poseKeyframes.length, 3);
  assert.equal(clip.poseKeyframes[0].rightArmZ, -2.9);
  assert.equal(clip.poseKeyframes[0].leftHandPose, 'heart');
  assert.equal(clip.poseKeyframes[1].hipsYOffset, 0.35);
  assert.equal(clip.poseKeyframes[1].rightHandPose, undefined);

  assert.throws(() => sanitizeGeneratedMotion('not json', 'test'), /有效的动作 JSON/);
  assert.throws(() => sanitizeGeneratedMotion({ name: 'bad', keyframes: [{ at: 0 }] }, 'test'), /关键帧不足/);
});

test('sanitizeGeneratedChoreography filters unknown IDs and clamps beats/bpm/transition', () => {
  const known = new Set(['wave', 'heart_hands', 'motion-ai-1']);
  const raw = JSON.stringify({
    name: '元气开场',
    bpm: 320,
    loop: true,
    steps: [
      { motionId: 'unknown_move', beats: 4, transition: 0.5 },
      { motionId: 'wave', beats: 4, transition: 3.5 },
      { motionId: 'motion-ai-1', beats: 40, transition: 1 },
      { motionId: 'heart_hands', beats: 2, transition: 0.5 },
    ],
  });
  const seq = sanitizeGeneratedChoreography(raw, (id) => known.has(id), '默认编舞');
  assert.equal(seq.bpm, 240);
  assert.equal(seq.steps.length, 3);
  assert.equal(seq.steps[0].motionId, 'wave');
  assert.equal(seq.steps[0].transition, 2);
  assert.equal(seq.steps[1].beats, 32);
  assert.equal(seq.steps[2].motionId, 'heart_hands');

  assert.throws(() => sanitizeGeneratedChoreography({ steps: [{ motionId: 'missing', beats: 4 }] }, () => false), /未选中可用/);
});

test('motion store imports AI pose clips and saves sequences with any preset action', () => {
  const db = new DatabaseSync(':memory:');
  let notified = 0;
  const store = createMotionStore(db, () => { notified += 1; });
  const clip = store.import({
    name: '挥手比心',
    fileName: 'ai-motion.json',
    format: 'ai',
    duration: 2.8,
    tracks: [],
    description: '先挥手再比心',
    poseKeyframes: [
      { at: 0, rightArmZ: -2.0, rightHandPose: 'wave', emotion: 'happy' },
      { at: 1, leftArmX: -1.0, rightArmX: -1.0, leftHandPose: 'heart', rightHandPose: 'heart', emotion: 'wink' },
    ],
  });
  assert.equal(clip.format, 'ai');
  assert.ok(clip.bones.includes('rightUpperArm'));
  const content = store.read(clip.id);
  assert.equal(content.poseKeyframes.length, 2);

  const seq = store.saveSequence({
    name: 'AI 舞台首秀',
    bpm: 124,
    loop: true,
    steps: [
      { motionId: clip.id, beats: 6, transition: 0.5 },
      { motionId: 'sing_idol', beats: 8, transition: 0.5 },
      { motionId: 'heart_hands', beats: 4, transition: 0.5 },
    ],
  });
  assert.equal(seq.steps.length, 3);
  assert.throws(() => store.deleteClip(clip.id), /编舞中使用/);
  assert.ok(notified >= 2);
  db.close();
});
