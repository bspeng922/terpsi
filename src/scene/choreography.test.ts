import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bone, Group } from 'three';
import { compileChoreography, playChoreography, STREET_SHOWCASE } from './choreography';
import { evaluatePoseKeyframes } from './poseKeyframeEval';
import { inspectMotionFile } from './motionImport';
import { createMotionRig } from './motionRig';
import type { AudioAnalysisFrame } from '../types/terpsi';

const quiet: AudioAnalysisFrame = {
  isPlaying: false, isBeat: false, bpm: 60, beatPhase: 0, bass: 0, mid: 0, high: 0, rms: 0, bins: [], energyLevel: 'low',
};

function motionFile(vrma: boolean) {
  const time = [0, 1];
  const rotations = [0, 0, 0, 1, 0, Math.SQRT1_2, 0, Math.SQRT1_2];
  const binary = Buffer.from(Float32Array.from([...time, ...rotations]).buffer);
  const model = {
    asset: { version: '2.0' }, buffers: [{ byteLength: binary.length }],
    nodes: [{ name: 'mixamorig:Head' }],
    bufferViews: [{ buffer: 0, byteLength: 8 }, { buffer: 0, byteOffset: 8, byteLength: 32 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR' },
      { bufferView: 1, componentType: 5126, count: 2, type: 'VEC4' },
    ],
    animations: [{ name: '转头', channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }], samplers: [{ input: 0, output: 1 }] }],
    ...(vrma ? { extensions: { VRMC_vrm_animation: { specVersion: '1.0', humanoid: { humanBones: { head: { node: 0 } } } } } } : {}),
  };
  const raw = Buffer.from(JSON.stringify(model));
  const json = Buffer.concat([raw, Buffer.alloc((4 - raw.length % 4) % 4, 0x20)]);
  const file = Buffer.alloc(28 + json.length + binary.length);
  file.write('glTF');
  file.writeUInt32LE(2, 4);
  file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(json.length, 12);
  file.write('JSON', 16);
  json.copy(file, 20);
  file.writeUInt32LE(binary.length, 20 + json.length);
  file.writeUInt32LE(0x004e4942, 24 + json.length);
  binary.copy(file, 28 + json.length);
  return new Uint8Array(file).buffer;
}

test('GLB aliases and VRMA humanoid nodes import and drive the same target rotation', () => {
  for (const format of ['vrma', 'glb']) {
    const file = inspectMotionFile(`turn.${format}`, motionFile(format === 'vrma'));
    assert.deepEqual(file.names, ['转头']);
    const clip = file.read(0);
    const rig = new Group();
    const head = new Bone();
    rig.add(head);
    const normalized = createMotionRig(rig, { head }, 1.6);
    const motion = compileChoreography({ ...STREET_SHOWCASE, loop: false, steps: [{ motionId: 'motion-test', beats: 2, transition: 0 }] }, new Map([['motion-test', clip]]));
    const animate = playChoreography(motion);
    animate(quiet, 0.01);
    normalized.apply(animate(quiet, 0.5), 0.05);
    assert.deepEqual(normalized.bones, ['head']);
    assert.ok(Math.abs(head.quaternion.y - Math.sin(Math.PI / 8)) < 0.001);
    assert.equal(animate(quiet, 0.5), null);
  }
});

test('choreography transitions, loops and follows the live tempo when configured', () => {
  const compiled = compileChoreography({ name: 'test', bpm: 120, loop: true, steps: [
    { motionId: 'dance_toprock', beats: 4, transition: 1 },
    { motionId: 'dance_locking', beats: 4, transition: 1 },
  ] });
  const move = playChoreography(compiled);
  assert.equal(move(quiet, 0)?.from?.action, 'dance_toprock');
  const halfway = move(quiet, 1.75);
  assert.equal(halfway?.to?.action, 'dance_locking');
  assert.equal(halfway?.blend, 0.5);
  assert.equal(move(quiet, 0.25)?.from?.action, 'dance_locking');
  assert.equal(move(quiet, 2)?.from?.action, 'dance_toprock');
  const synced = playChoreography(compiled);
  const live = { ...quiet, isPlaying: true };
  synced(live, 0);
  assert.equal(synced(live, 4)?.from?.action, 'dance_locking');
});

test('poseKeyframeEval interpolates AI keyframes and choreography compiles AI clips with all preset actions', () => {
  const keyframes = [
    { at: 0, rightArmZ: -0.3, rootYaw: 0, rightHandPose: 'relaxed' as const, emotion: 'happy' as const },
    { at: 0.5, rightArmZ: -2.1, rootYaw: Math.PI, rightHandPose: 'peace' as const, emotion: 'excited' as const },
    { at: 1, rightArmZ: -0.3, rootYaw: Math.PI * 2, rightHandPose: 'relaxed' as const, emotion: 'happy' as const },
  ];
  const quarter = evaluatePoseKeyframes(keyframes, 0.25);
  assert.ok(Math.abs((quarter.pose.rightArmZ ?? 0) - -1.2) < 0.001);
  assert.ok(Math.abs((quarter.pose.rootYaw ?? 0) - Math.PI * 0.5) < 0.001);
  assert.equal(quarter.pose.rightHandPose, 'peace');
  assert.equal(quarter.emotion, 'excited');

  const compiled = compileChoreography(
    {
      name: 'AI Stage',
      bpm: 120,
      loop: false,
      steps: [
        { motionId: 'motion-ai-1', beats: 4, transition: 0.5 },
        { motionId: 'heart_hands', beats: 4, transition: 0.5 },
      ],
    },
    new Map([['motion-ai-1', { duration: 2.0, tracks: [], poseKeyframes: keyframes }]]),
  );
  const tick = playChoreography(compiled);
  const first = tick(quiet, 0);
  assert.equal(first?.from?.clip?.poseKeyframes?.length, 3);
  const second = tick(quiet, 2.1);
  assert.equal(second?.from?.action, 'heart_hands');
});
