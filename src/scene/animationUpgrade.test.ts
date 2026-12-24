import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { openCompanionDatabase } from '../../desktop/companion-db.mjs';
import { MOTION_BONES, validateMotionTracks } from '../../desktop/motion-format.mjs';
import { createInitialDanceState } from '../engine/danceStateMachine';
import { createMotionStore } from '../../desktop/motion-store.mjs';
import { BUILTIN_MOTION_CLIPS } from './builtInMotions';
import { compileChoreography, playChoreography } from './choreography';
import { createAnimatorContext, updateAvatarAnimation } from './danceAnimator';
import { loadExternalAvatarSource, type PreparedAvatar } from './externalAvatar';
import { createEmbeddedAnimationController } from './embeddedMotion';
import { createFootIkSolver } from './footIk';
import { createNativeMotionRig, parseNativeMotionBinary } from './nativeMotion';
import { IDLE_AUDIO_FRAME } from '../utils/musicTelemetry';
import type { MotionBone, MotionContent } from '../types/motions';
import { createHandPoseRig, resolveActionHandPoses } from './handPoses';
import { createIdleDirectorState, stepIdleDirector } from './idleDirector';
import { inspectMotionFile } from './motionImport';
import { ACTION_POSES, PRESET_ACTIONS } from './presetActions';
import { createGlbSpringPhysics } from './springPhysics';

test('four-part Biped finger chains curl the three phalanges without moving the palm', () => {
  const hand = new THREE.Bone();
  let parent = hand;
  const finger = ['1', '11', '12', '13'].map((segment, index) => {
    const bone = new THREE.Bone();
    bone.name = `Bip001-L-Finger${segment}_0${30 + index}`;
    bone.position.x = 0.03;
    parent.add(bone);
    parent = bone;
    return bone;
  });
  hand.updateMatrixWorld(true);
  const rig = createHandPoseRig({ skeletons: new Set([new THREE.Skeleton([hand, ...finger])]), leftHand: hand });
  assert.equal(rig?.fingerCount, 3);
  rig!.apply('fist', 'relaxed', 0.1);
  const rest = new THREE.Quaternion();
  assert.ok(finger[0].quaternion.equals(rest));
  for (const joint of finger.slice(1)) assert.ok(joint.quaternion.angleTo(rest) > 0.5);
});

test('hand pose rig detects GLB finger chains and differentiates open, fist, and peace poses', () => {
  const root = new THREE.Group();
  const leftHand = new THREE.Bone();
  leftHand.name = 'mixamorig:LeftHand';
  leftHand.position.set(0.5, 1.2, 0);
  root.add(leftHand);

  const bones: THREE.Bone[] = [leftHand];
  const fingerBones = new Map<string, THREE.Bone>();

  for (const [finger, zOff] of [['Thumb', 0.04], ['Index', 0.02], ['Middle', 0], ['Ring', -0.02], ['Little', -0.04]] as const) {
    let parent: THREE.Object3D = leftHand;
    for (let seg = 1; seg <= 3; seg++) {
      const b = new THREE.Bone();
      b.name = `mixamorig:LeftHand${finger}${seg}`;
      b.position.set(0.03, 0, seg === 1 ? zOff : 0);
      parent.add(b);
      bones.push(b);
      fingerBones.set(`${finger}${seg}`, b);
      parent = b;
    }
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  const rig = createHandPoseRig({ skeletons: new Set([skeleton]), leftHand });
  assert.ok(rig, 'hand pose rig must bind GLB fingers');
  assert.equal(rig.fingerCount, 15);

  const restIndex = fingerBones.get('Index1')!.quaternion.clone();
  const restRing = fingerBones.get('Ring1')!.quaternion.clone();

  // Drive 'peace' pose: index stays near straight, ring curls deeply
  for (let i = 0; i < 30; i++) rig.apply('peace', 'relaxed', 1 / 60);
  const indexAnglePeace = fingerBones.get('Index1')!.quaternion.angleTo(restIndex);
  const ringAnglePeace = fingerBones.get('Ring1')!.quaternion.angleTo(restRing);
  assert.ok(ringAnglePeace > 0.9, `ring finger should curl deeply in peace pose, got ${ringAnglePeace}`);
  assert.ok(indexAnglePeace < 0.35, `index finger should remain mostly straight in peace pose, got ${indexAnglePeace}`);

  // Drive 'fist' pose: both index and ring curl deeply
  for (let i = 0; i < 30; i++) rig.apply('fist', 'relaxed', 1 / 60);
  const indexAngleFist = fingerBones.get('Index1')!.quaternion.angleTo(restIndex);
  assert.ok(indexAngleFist > 0.9, `index finger should curl deeply in fist pose, got ${indexAngleFist}`);

  const resolved = resolveActionHandPoses('victory_v', 'happy');
  assert.deepEqual(resolved, { left: 'peace', right: 'peace' });
});

test('GLB spring physics discovers hair/skirt chains and produces inertial secondary swing', () => {
  const root = new THREE.Group();
  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 1.4, 0);
  root.add(head);

  const hair1 = new THREE.Bone();
  hair1.name = 'Hair_Back_01';
  hair1.position.set(0, -0.05, -0.14);
  head.add(hair1);

  const hair2 = new THREE.Bone();
  hair2.name = 'Hair_Back_02';
  hair2.position.set(0, -0.15, 0);
  hair1.add(hair2);

  const skeleton = new THREE.Skeleton([head, hair1, hair2]);
  const spring = createGlbSpringPhysics({
    root,
    skeletons: new Set([skeleton]),
    exclude: new Set([head]),
    head,
    height: 1.6,
  });

  assert.ok(spring, 'spring physics must discover hair chain');
  assert.equal(spring.chainCount, 1);
  const restQuat = hair1.quaternion.clone();

  // Snap head sharply sideways to induce inertia on trailing hair
  head.position.x = 0.28;
  spring.update(1 / 60);
  const swungAngle = hair1.quaternion.angleTo(restQuat);
  assert.ok(swungAngle > 0.05 && swungAngle < 0.7, `expected natural bounded hair lag, got ${swungAngle}`);

  // Reset restores rest pose cleanly
  spring.reset();
  assert.ok(hair1.quaternion.angleTo(restQuat) < 1e-4);

  // At rest with no body movement, zero static gravity drift (prevents clothing/hair clipping)
  for (let i = 0; i < 15; i++) spring.update(1 / 60);
  assert.ok(hair1.quaternion.angleTo(restQuat) < 1e-3, 'resting spring chain should not collapse under static gravity');
});

test('GLB spring physics skips SkirtRoot hubs and fitted cloth bones and keeps skirt outside rest cone', () => {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.9, 0);
  root.add(hips);

  const skirtRoot = new THREE.Bone();
  skirtRoot.name = 'SkirtRoot';
  hips.add(skirtRoot);

  const skirtL = new THREE.Bone();
  skirtL.name = 'Skirt_L_01';
  skirtL.position.set(0.15, -0.05, 0.12);
  skirtRoot.add(skirtL);

  const skirtLEnd = new THREE.Bone();
  skirtLEnd.name = 'Skirt_L_02';
  skirtLEnd.position.set(0.06, -0.18, 0.04);
  skirtL.add(skirtLEnd);

  const skirtR = new THREE.Bone();
  skirtR.name = 'Skirt_R_01';
  skirtR.position.set(-0.15, -0.05, 0.12);
  skirtRoot.add(skirtR);

  const fittedCloth = new THREE.Bone();
  fittedCloth.name = 'Bn_r_clothB_001';
  fittedCloth.position.set(0.2, 0.3, 0);
  hips.add(fittedCloth);

  const skeleton = new THREE.Skeleton([hips, skirtRoot, skirtL, skirtLEnd, skirtR, fittedCloth]);
  const spring = createGlbSpringPhysics({
    root,
    skeletons: new Set([skeleton]),
    exclude: new Set([hips]),
    hips,
    height: 1.6,
  });
  assert.ok(spring);

  const restSkirtRoot = skirtRoot.quaternion.clone();
  const restCloth = fittedCloth.quaternion.clone();

  // Move hips sharply; SkirtRoot hub and fitted cloth must remain completely untouched
  hips.position.set(0.2, 0.9, 0.15);
  for (let i = 0; i < 10; i++) spring.update(1 / 60);

  assert.ok(skirtRoot.quaternion.angleTo(restSkirtRoot) < 1e-6, 'SkirtRoot multi-branch hub must never rotate');
  assert.ok(fittedCloth.quaternion.angleTo(restCloth) < 1e-6, 'fitted cloth bone must be excluded from spring physics');
});

test('analytical 2-bone foot IK prevents ankle penetration below ground plane during crouch', () => {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.position.set(0, 0.9, 0);
  root.add(hips);

  const thigh = new THREE.Bone();
  thigh.position.set(0.1, 0, 0);
  hips.add(thigh);

  const shin = new THREE.Bone();
  shin.position.set(0, -0.45, 0);
  thigh.add(shin);

  const foot = new THREE.Bone();
  foot.position.set(0, -0.45, 0);
  shin.add(foot);

  root.updateMatrixWorld(true);
  const ik = createFootIkSolver(root, {
    leftUpperLeg: thigh,
    leftLowerLeg: shin,
    leftFoot: foot,
  });
  assert.ok(ik, 'foot IK solver must initialize on valid leg chain');

  // Drop hips 18cm straight down -> without IK foot sinks to y = -0.18
  hips.position.y = 0.72;
  root.updateMatrixWorld(true);
  assert.ok(foot.getWorldPosition(new THREE.Vector3()).y < -0.15);

  for (let i = 0; i < 25; i++) ik.apply(true, 1 / 60);
  const solvedY = foot.getWorldPosition(new THREE.Vector3()).y;
  assert.ok(solvedY > -0.035, `IK should keep planted ankle near floor (y~0), got ${solvedY}`);
});

test('idle micro-behavior director schedules smooth organic poses and resets when interrupted', () => {
  const state = createIdleDirectorState();
  state.cooldown = 0.05;
  assert.equal(stepIdleDirector(state, 0.02, true, () => 0.3), null);
  const activePose = stepIdleDirector(state, 0.5, true, () => 0.3);
  assert.ok(activePose && Object.keys(activePose).length > 0, 'idle director should emit micro-behavior pose after cooldown');
  assert.equal(stepIdleDirector(state, 0.1, false), null, 'interruption should cancel active idle micro-behavior');
});

test('BVH importer parses multi-bone hierarchy, compresses keyframes, and saves to motion store', () => {
  const frames: string[] = [];
  for (let i = 0; i < 60; i++) {
    const t = i / 30;
    const sway = Math.sin(t * Math.PI * 2) * 20;
    const lift = Math.abs(Math.sin(t * Math.PI * 2)) * 8;
    // Root(6) + Spine(3) + LeftShoulder(3) + LeftArm(3) = 15 channels
    frames.push(`${(sway * 0.2).toFixed(3)} ${(90 + lift).toFixed(3)} 0 ${sway.toFixed(3)} 0 0 0 ${(sway * 0.5).toFixed(3)} 0 0 0 ${(sway * 0.4).toFixed(3)} ${(sway * 1.5).toFixed(3)} 0 0`);
  }
  const bvh = [
    'HIERARCHY',
    'ROOT Hips',
    '{',
    '  OFFSET 0.0 90.0 0.0',
    '  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation',
    '  JOINT Spine',
    '  {',
    '    OFFSET 0.0 15.0 0.0',
    '    CHANNELS 3 Zrotation Xrotation Yrotation',
    '    JOINT LeftShoulder',
    '    {',
    '      OFFSET 10.0 25.0 0.0',
    '      CHANNELS 3 Zrotation Xrotation Yrotation',
    '      JOINT LeftArm',
    '      {',
    '        OFFSET 15.0 0.0 0.0',
    '        CHANNELS 3 Zrotation Xrotation Yrotation',
    '        End Site { OFFSET 25.0 0.0 0.0 }',
    '      }',
    '    }',
    '    JOINT Head',
    '    {',
    '      OFFSET 0.0 40.0 0.0',
    '      CHANNELS 0',
    '      End Site { OFFSET 0.0 20.0 0.0 }',
    '    }',
    '  }',
    '}',
    'MOTION',
    `Frames: ${frames.length}`,
    'Frame Time: 0.0333333',
    ...frames,
  ].join('\n');

  const bytes = new TextEncoder().encode(bvh);
  const inspected = inspectMotionFile('hiphop_groove.bvh', bytes.buffer);
  assert.deepEqual(inspected.names, ['hiphop_groove']);
  const clip = inspected.read(0);
  assert.equal(clip.format, 'bvh');
  assert.ok(clip.tracks.some((t) => t.bone === 'hips'));
  assert.ok(clip.tracks.some((t) => t.bone === 'leftShoulder'));
  assert.ok(clip.tracks.some((t) => t.bone === 'leftUpperArm'));
  assert.ok(clip.tracks.some((t) => t.bone === 'rootPos'));

  // Persist into SQLite motion store
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terpsi-bvh-'));
  const db = openCompanionDatabase(path.join(dir, 'motions.sqlite'));
  try {
    const store = createMotionStore(db, () => {});
    const saved = store.import(clip);
    assert.equal(saved.format, 'bvh');
    assert.ok(saved.bones.includes('leftShoulder'));
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('VMD importer decodes Shift-JIS MMD bones, converts LH to RH quaternions, and bakes Bezier curves', () => {
  // Build a minimal valid VMD 0002 binary buffer with 2 bones (センター & 上半身) across frames 0 and 30
  // Shift-JIS bytes: センター = [0x83, 0x5A, 0x83, 0x93, 0x83, 0x5E, 0x81, 0x5B]
  // Shift-JIS bytes: 上半身   = [0x8F, 0xE3, 0x94, 0xBC, 0x90, 0x67]
  const centerSjis = [0x83, 0x5a, 0x83, 0x93, 0x83, 0x5e, 0x81, 0x5b];
  const upperSjis = [0x8f, 0xe3, 0x94, 0xbc, 0x90, 0x67];

  const records = [
    { name: centerSjis, frame: 0, pos: [0, 0, 0], quat: [0, 0, 0, 1], bezier: [20, 20, 107, 107] },
    { name: centerSjis, frame: 30, pos: [2, 1.5, -1], quat: [0, 0.38268, 0, 0.92388], bezier: [10, 90, 110, 120] },
    { name: upperSjis, frame: 0, pos: [0, 0, 0], quat: [0, 0, 0, 1], bezier: [20, 20, 107, 107] },
    { name: upperSjis, frame: 30, pos: [0, 0, 0], quat: [-0.25882, 0, 0, 0.96593], bezier: [20, 20, 107, 107] },
  ];

  const buffer = new ArrayBuffer(30 + 20 + 4 + records.length * 111);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  bytes.set(new TextEncoder().encode('Vocaloid Motion Data 0002'), 0);
  bytes.set(new TextEncoder().encode('TerpsiTest'), 30);
  view.setUint32(50, records.length, true);

  records.forEach((rec, i) => {
    const base = 54 + i * 111;
    bytes.set(rec.name, base);
    view.setUint32(base + 15, rec.frame, true);
    view.setFloat32(base + 19, rec.pos[0], true);
    view.setFloat32(base + 23, rec.pos[1], true);
    view.setFloat32(base + 27, rec.pos[2], true);
    view.setFloat32(base + 31, rec.quat[0], true);
    view.setFloat32(base + 35, rec.quat[1], true);
    view.setFloat32(base + 39, rec.quat[2], true);
    view.setFloat32(base + 43, rec.quat[3], true);
    // Rotation Bezier control points at indices 3, 7, 11, 15 of the 64-byte interpolation block
    bytes[base + 47 + 3] = rec.bezier[0];
    bytes[base + 47 + 7] = rec.bezier[1];
    bytes[base + 47 + 11] = rec.bezier[2];
    bytes[base + 47 + 15] = rec.bezier[3];
  });

  const inspected = inspectMotionFile('mmd_dance.vmd', buffer);
  const clip = inspected.read(0);
  assert.equal(clip.format, 'vmd');
  assert.ok(clip.duration >= 1);

  const spineTrack = clip.tracks.find((t) => t.bone === 'spine');
  assert.ok(spineTrack, 'Shift-JIS 上半身 must map to spine');
  // MMD qx = -0.25882 -> glTF RH qx = +0.25882
  const endQx = spineTrack.values[spineTrack.values.length - 4];
  assert.ok(endQx > 0.24 && endQx < 0.27, `expected negated LH->RH qx ~0.259, got ${endQx}`);

  const hipsTrack = clip.tracks.find((t) => t.bone === 'hips');
  assert.ok(hipsTrack && hipsTrack.times.length > 2, 'non-linear Bezier curve should bake intermediate samples');
  assert.ok(clip.tracks.some((t) => t.bone === 'rootPos'), 'センター translation should emit rootPos');
});

test('expanded preset action catalog provides 78+ valid actions including new dance styles', () => {
  assert.ok(PRESET_ACTIONS.length >= 78, `expected >= 78 actions, got ${PRESET_ACTIONS.length}`);
  const sampleCtx = { p: 1.5, half: 0.75, bass: 0.6, mid: 0.4, high: 0.3, energy: 0.8, lookX: 0.1, lookY: -0.1 };
  for (const id of ['dance_waacking', 'dance_house', 'dance_shuffle', 'dance_ballet_turn', 'hair_flip', 'finger_gun', 'camera_pose', 'stretch_yawn'] as const) {
    const fn = ACTION_POSES[id];
    assert.ok(typeof fn === 'function', `${id} must exist in ACTION_POSES`);
    const pose = fn(sampleCtx);
    for (const [k, v] of Object.entries(pose)) {
      if (typeof v === 'number') assert.ok(Number.isFinite(v), `${id}.${k} must be finite`);
    }
  }
});

test('built-in Nanally GLB loads upright with full rig, 30 fingers, face bones, springs, and plays built-in skill clips', async () => {
  const prevSelf = (globalThis as Record<string, unknown>).self;
  const prevBitmap = (globalThis as Record<string, unknown>).createImageBitmap;
  (globalThis as Record<string, unknown>).self = globalThis;
  (globalThis as Record<string, unknown>).createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terpsi-nanally-'));
  const db = openCompanionDatabase(path.join(dir, 'motions.sqlite'));
  try {
    for (const avatarName of ['nanally', 'lacrimosa', 'hitori'] as const) {
      const bytes = fs.readFileSync(path.resolve(`src/assets/avatars/${avatarName}.glb`));
      const avatar = await loadExternalAvatarSource({ name: avatarName, bytes }, false);
      try {
        avatar.root.updateMatrixWorld(true);
        assert.equal(avatar.motionSupport, 'full', `${avatarName} must have full motion support`);
        assert.equal(avatar.handRig?.fingerCount, 30, `${avatarName} must bind all 30 fingers`);
        assert.ok((avatar.motionRig?.bones.length ?? 0) >= 21, `${avatarName} must bind >= 21 motion bones`);
        assert.ok(avatar.applyFacePose, `${avatarName} should bind GLB face pose driver`);
        assert.ok((avatar.springPhysics?.chainCount ?? 0) >= 10, `${avatarName} should bind spring chains`);

        const headPos = avatar.head.getWorldPosition(new THREE.Vector3());
        const hipsPos = avatar.hips.getWorldPosition(new THREE.Vector3());
        const lHand = avatar.leftHand!.getWorldPosition(new THREE.Vector3());
        const rHand = avatar.rightHand!.getWorldPosition(new THREE.Vector3());
        const lFoot = avatar.leftFoot!.getWorldPosition(new THREE.Vector3());
        const rFoot = avatar.rightFoot!.getWorldPosition(new THREE.Vector3());
        assert.ok(headPos.y > 1.2 && headPos.y > hipsPos.y, `${avatarName} bind pose must stand upright`);
        assert.ok(Math.abs(lHand.x + rHand.x) < 0.01 && Math.abs(lHand.z - rHand.z) < 0.01, `${avatarName} hands must be symmetric`);
        assert.ok(Math.abs(lFoot.x + rFoot.x) < 0.01 && Math.abs(lFoot.z - rFoot.z) < 0.01, `${avatarName} feet must be symmetric`);

        if (avatarName === 'nanally') {
          const store = createMotionStore(db, () => {});
          assert.equal(BUILTIN_MOTION_CLIPS.length, 4);
          for (const clip of BUILTIN_MOTION_CLIPS) {
            validateMotionTracks(clip.content.tracks, clip.content.duration);
            const savedSeq = store.saveSequence({
              name: clip.name,
              bpm: clip.bpm,
              loop: false,
              steps: [{ motionId: clip.id, beats: clip.beats, transition: 0.5 }],
            });
            assert.equal(savedSeq.steps[0].motionId, clip.id);

            const compiled = compileChoreography(savedSeq);
            const tick = playChoreography(compiled, false);
            const idleAudio = { ...IDLE_AUDIO_FRAME, bpm: clip.bpm };
            let fwdZSum = 0;
            let fwdSamples = 0;
            for (let step = 0; step < 60; step++) {
              const frame = tick(idleAudio, 0.1);
              avatar.motionRig?.apply(frame, 0.1);
              avatar.handRig?.apply('peace', 'wave', 0.1);
              assert.ok(Number.isFinite(avatar.root.position.y));
              assert.ok(Number.isFinite(avatar.head.quaternion.w));
              if (frame) {
                avatar.root.updateMatrixWorld(true);
                const la = avatar.leftUpperArm.getWorldPosition(new THREE.Vector3());
                const ra = avatar.rightUpperArm.getWorldPosition(new THREE.Vector3());
                const hp = avatar.hips.getWorldPosition(new THREE.Vector3());
                const hd = avatar.head.getWorldPosition(new THREE.Vector3());
                const fwd = new THREE.Vector3().crossVectors(ra.sub(la).normalize(), hd.sub(hp).normalize()).normalize();
                fwdZSum += fwd.z;
                fwdSamples++;
              }
            }
            const avgFwdZ = fwdSamples > 0 ? fwdZSum / fwdSamples : 0;
            assert.ok(avgFwdZ > 0.45, `${clip.id} must face toward viewer (+Z), got avgFwdZ=${avgFwdZ.toFixed(2)}`);
            avatar.motionRig?.apply(null, 0);
          }
        }
      } finally {
        avatar.dispose();
      }
    }
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
    if (prevSelf === undefined) delete (globalThis as Record<string, unknown>).self;
    else (globalThis as Record<string, unknown>).self = prevSelf;
    if (prevBitmap === undefined) delete (globalThis as Record<string, unknown>).createImageBitmap;
    else (globalThis as Record<string, unknown>).createImageBitmap = prevBitmap;
  }
});

test('native full-skeleton .tmot clips decode and drive 200+ authored bones facing +Z on matching avatars', async () => {
  const prevSelf = (globalThis as Record<string, unknown>).self;
  const prevBitmap = (globalThis as Record<string, unknown>).createImageBitmap;
  (globalThis as Record<string, unknown>).self = globalThis;
  (globalThis as Record<string, unknown>).createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

  try {
    const tmotFiles: Record<string, string> = {
      'builtin-nanally-skill': 'src/assets/motions/nanally-extra-attack.tmot',
      'builtin-nanally-spin': 'src/assets/motions/nanally-spin-strike.tmot',
      'builtin-lacrimosa-show': 'src/assets/motions/lacrimosa-stand-show.tmot',
      'builtin-shibahu-show': 'src/assets/motions/shibahu-dance-show.tmot',
    };
    const cache = new Map<string, PreparedAvatar>();
    try {
      for (const meta of BUILTIN_MOTION_CLIPS) {
        const target = meta.nativeTarget!;
        let avatar = cache.get(target);
        if (!avatar) {
          const bytes = fs.readFileSync(path.resolve(`src/assets/avatars/${target}.glb`));
          avatar = await loadExternalAvatarSource({ name: target, bytes }, false);
          cache.set(target, avatar);
        }
        const nativeRig = avatar.nativeMotionRig;
        assert.ok(nativeRig && nativeRig.boneCount >= 200);
        const raw = fs.readFileSync(path.resolve(tmotFiles[meta.id]));
        const clip = parseNativeMotionBinary(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
        assert.ok(clip.rotTracks.size >= 180, `${meta.id} should drive >= 180 rotation bones`);

        const joints = new Map<string, THREE.Object3D>();
        avatar.root.traverse((node) => {
          if ((node as THREE.Bone).isBone) joints.set(node.userData.name ?? node.name, node);
        });
        const unkeyed = [...joints].find(([name]) => !clip.rotTracks.has(name) && !clip.posTracks.has(name))?.[1];
        const rotationOnly = [...joints].find(([name]) => clip.rotTracks.has(name) && !clip.posTracks.has(name))?.[1];
        assert.ok(unkeyed && rotationOnly);
        const restRotation = unkeyed.quaternion.clone().normalize();
        const restPosition = rotationOnly.position.clone();
        unkeyed.rotateX(0.4);
        rotationOnly.position.y += 0.05;

        const sampleTime = clip.duration * 0.34;
        assert.ok(nativeRig.apply(clip, sampleTime, 0));
        assert.ok(unkeyed.quaternion.clone().normalize().angleTo(restRotation) < 1e-5);
        assert.ok(rotationOnly.position.equals(restPosition));
        avatar.applyJointCorrectives?.(clip);
        avatar.syncLegClothing?.(clip.rotTracks);
        for (const [name, track] of clip.rotTracks) {
          const joint = joints.get(name);
          assert.ok(joint, `${meta.id} rotation has no joint named ${name}`);
          const expected = new THREE.Quaternion().fromArray(track.evaluate(sampleTime)).normalize();
          assert.ok(joint.quaternion.angleTo(expected) < 1e-5, `${name} must retain its native rotation`);
        }
        for (const [name, track] of clip.posTracks) {
          const joint = joints.get(name);
          assert.ok(joint, `${meta.id} translation has no joint named ${name}`);
          const expected = new THREE.Vector3().fromArray(track.evaluate(sampleTime));
          assert.ok(joint.position.distanceTo(expected) < 1e-5, `${name} must retain its native translation`);
        }

        let fwdZSum = 0;
        const samples = 40;
        for (let i = 0; i <= samples; i++) {
          const t = (clip.duration * i) / samples;
          const driven: boolean = nativeRig.apply(clip, t, 0.05);
          assert.equal(driven, true);
          avatar.root.updateMatrixWorld(true);
          const la = avatar.leftUpperArm.getWorldPosition(new THREE.Vector3());
          const ra = avatar.rightUpperArm.getWorldPosition(new THREE.Vector3());
          const hp = avatar.hips.getWorldPosition(new THREE.Vector3());
          const hd = avatar.head.getWorldPosition(new THREE.Vector3());
          const fwd = new THREE.Vector3().crossVectors(ra.sub(la).normalize(), hd.sub(hp).normalize()).normalize();
          assert.ok(Number.isFinite(fwd.z));
          fwdZSum += fwd.z;
        }
        const avgFwdZ = fwdZSum / (samples + 1);
        assert.ok(avgFwdZ > 0.45, `native ${meta.id} must face viewer (+Z), got avgFwdZ=${avgFwdZ.toFixed(2)}`);
        nativeRig.apply(null, 0, 0);
      }
    } finally {
      for (const avatar of cache.values()) avatar.dispose();
    }
  } finally {
    if (prevSelf === undefined) delete (globalThis as Record<string, unknown>).self;
    else (globalThis as Record<string, unknown>).self = prevSelf;
    if (prevBitmap === undefined) delete (globalThis as Record<string, unknown>).createImageBitmap;
    else (globalThis as Record<string, unknown>).createImageBitmap = prevBitmap;
  }
});

test('embedded full-skeleton animation controller plays imported GLB clips and restores rest pose cleanly', () => {
  const scene = new THREE.Group();
  const rootBone = new THREE.Bone();
  rootBone.name = 'Bip001_Pelvis';
  const fingerBone = new THREE.Bone();
  fingerBone.name = 'Bip001_Finger1';
  rootBone.add(fingerBone);
  scene.add(rootBone);

  const skeleton = new THREE.Skeleton([rootBone, fingerBone]);
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 3);
  const track = new THREE.QuaternionKeyframeTrack(
    'Bip001_Finger1.quaternion',
    [0, 0.5],
    [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w],
  );
  const validClip = new THREE.AnimationClip('Armature|char_skill_demo', 0.5, [track]);
  const staticClip = new THREE.AnimationClip('Static Pose', 0, []);

  const controller = createEmbeddedAnimationController(scene, [validClip, staticClip], new Set([skeleton]));
  assert.ok(controller);
  assert.equal(controller.clips.length, 1);
  assert.equal(controller.clips[0].name, 'char_skill_demo');

  assert.equal(controller.play(0), true);
  assert.equal(controller.isPlaying(), true);
  for (let i = 0; i < 3; i++) assert.equal(controller.update(0.1), true);
  assert.ok(fingerBone.quaternion.angleTo(q0) > 0.3, 'embedded clip should rotate authored finger bone');

  controller.stop();
  assert.equal(controller.isPlaying(), false);
  controller.update(0);
  assert.ok(fingerBone.quaternion.angleTo(q0) < 1e-4, 'stopping should restore bone rest quaternion');
  controller.dispose();
});

test('skirt and lower-waist cloth panels deflect clear of lifted thighs without 0.24 rad clamping', () => {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.9, 0);
  root.add(hips);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.08, 0);
  hips.add(spine);

  const lThigh = new THREE.Bone();
  lThigh.name = 'LeftUpLeg';
  lThigh.position.set(0.08, -0.02, 0);
  hips.add(lThigh);

  const lShin = new THREE.Bone();
  lShin.name = 'LeftLeg';
  lShin.position.set(0, -0.4, 0);
  lThigh.add(lShin);

  // Hitori-style skirt chain with co-located pivot + hanging skirt segment
  const skirtPivot = new THREE.Bone();
  skirtPivot.name = 'Skirt2_L_001';
  skirtPivot.position.set(0.08, 0, 0.09);
  hips.add(skirtPivot);

  const skirtPanel = new THREE.Bone();
  skirtPanel.name = 'Skirt2_L';
  skirtPanel.position.set(0, -0.001, 0);
  skirtPivot.add(skirtPanel);

  const skirtTip = new THREE.Bone();
  skirtTip.name = 'Skirt2_L_end';
  skirtTip.position.set(0, -0.18, 0);
  skirtPanel.add(skirtTip);

  // Nanally-style waist cloth skirt chain hanging from spine over front thigh
  const clothRoot = new THREE.Bone();
  clothRoot.name = 'Bn_l_clothA_001';
  clothRoot.position.set(0.08, 0.02, 0.09);
  spine.add(clothRoot);

  const clothMid = new THREE.Bone();
  clothMid.name = 'Bn_l_clothA_002';
  clothMid.position.set(0, -0.18, 0.01);
  clothRoot.add(clothMid);

  const clothTip = new THREE.Bone();
  clothTip.name = 'Bn_l_clothA_end';
  clothTip.position.set(0, -0.12, 0);
  clothMid.add(clothTip);

  const skeleton = new THREE.Skeleton([hips, spine, lThigh, lShin, skirtPivot, skirtPanel, skirtTip, clothRoot, clothMid, clothTip]);
  const spring = createGlbSpringPhysics({
    root,
    skeletons: new Set([skeleton]),
    exclude: new Set([hips, spine, lThigh, lShin]),
    hips,
    spine,
    leftUpperLeg: lThigh,
    leftLowerLeg: lShin,
    height: 1.6,
  });
  assert.ok(spring);

  const restPivot = skirtPivot.quaternion.clone();
  const restSkirt = skirtPanel.quaternion.clone();
  const restCloth = clothRoot.quaternion.clone();

  // At rest, deflect-only cloth remains stationary
  for (let i = 0; i < 10; i++) spring.update(1 / 60);
  assert.ok(clothRoot.quaternion.angleTo(restCloth) < 1e-4, 'waist cloth must stay crisp when legs are at rest');

  // Raise left thigh sharply forward (-1.15 rad ~ 66 deg, e.g. sit/kick)
  lThigh.rotation.x = -1.15;
  for (let i = 0; i < 15; i++) spring.update(1 / 60);

  const skirtAngle = skirtPivot.quaternion.angleTo(restPivot) + skirtPanel.quaternion.angleTo(restSkirt);
  const clothAngle = clothRoot.quaternion.angleTo(restCloth);
  assert.ok(skirtAngle > 0.5, `skirt chain must lift well beyond old 0.24 rad cap to clear thigh, got ${skirtAngle}`);
  assert.ok(clothAngle > 0.25, `waist cloth skirt panel must deflect forward around lifted thigh, got ${clothAngle}`);
});

test('GLB spring physics binds HairFront_Middle, hari back hair, accessories, belt & jacket hems while excluding hand fingers', () => {
  const root = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'Hips'; hips.position.set(0, 0.9, 0); root.add(hips);
  const spine = new THREE.Bone(); spine.name = 'Spine'; spine.position.set(0, 0.14, 0); hips.add(spine);
  const upperChest = new THREE.Bone(); upperChest.name = 'Spine2'; upperChest.position.set(0, 0.16, 0); spine.add(upperChest);
  const head = new THREE.Bone(); head.name = 'Head'; head.position.set(0, 0.26, 0); upperChest.add(head);
  const leftHand = new THREE.Bone(); leftHand.name = 'LeftHand'; leftHand.position.set(-0.4, 0.05, 0); upperChest.add(leftHand);
  const handFinger = new THREE.Bone(); handFinger.name = 'LeftHandMiddle1'; handFinger.position.set(-0.04, 0, 0); leftHand.add(handFinger);
  const handFinger2 = new THREE.Bone(); handFinger2.name = 'LeftHandMiddle2'; handFinger2.position.set(-0.03, 0, 0); handFinger.add(handFinger2);

  // Hitori-style center bangs ("Middle" must not be mis-excluded by finger filters)
  const bangs1 = new THREE.Bone(); bangs1.name = 'HairFront_Middle.001'; bangs1.position.set(0, 0.04, 0.12); head.add(bangs1);
  const bangs2 = new THREE.Bone(); bangs2.name = 'HairFront_Middle.002'; bangs2.position.set(0, -0.06, 0); bangs1.add(bangs2);

  // Nanally-style misspelled back hair ("hari") with 1-level branching hub
  const hari1 = new THREE.Bone(); hari1.name = 'Bn_m_hariB_01'; hari1.position.set(0, -0.05, -0.1); head.add(hari1);
  const hariHub = new THREE.Bone(); hariHub.name = 'Bn_m_hariB_02'; hariHub.position.set(0, -0.08, -0.02); hari1.add(hariHub);
  const hariA = new THREE.Bone(); hariA.name = 'Bn_m_hariBa_01'; hariA.position.set(0.06, -0.07, 0); hariHub.add(hariA);
  const hariB = new THREE.Bone(); hariB.name = 'Bn_m_hariBb_01'; hariB.position.set(-0.06, -0.07, 0); hariHub.add(hariB);

  // Shibahu dogtag + Lacrimosa gongpai + Shibahu belt + Shibahu jacket flap
  const dogtag1 = new THREE.Bone(); dogtag1.name = 'Shibahu_Dogtag1'; dogtag1.position.set(-0.06, 0.08, 0.08); head.add(dogtag1);
  const dogtag2 = new THREE.Bone(); dogtag2.name = 'Shibahu_Dogtag2'; dogtag2.position.set(0, -0.05, 0); dogtag1.add(dogtag2);
  const gongpai1 = new THREE.Bone(); gongpai1.name = 'Bn_m_gongpai_001'; gongpai1.position.set(-0.1, 0.02, 0.16); hips.add(gongpai1);
  const gongpai2 = new THREE.Bone(); gongpai2.name = 'Bn_m_gongpai_002'; gongpai2.position.set(0, -0.09, 0.01); gongpai1.add(gongpai2);
  const belt1 = new THREE.Bone(); belt1.name = 'Shibahu_Belt1'; belt1.position.set(0.04, -0.04, 0.16); hips.add(belt1);
  const belt2 = new THREE.Bone(); belt2.name = 'Shibahu_Belt2'; belt2.position.set(0, -0.05, 0); belt1.add(belt2);
  const jacket1 = new THREE.Bone(); jacket1.name = 'Shibahu_JacketA1'; jacket1.position.set(0.12, -0.06, 0.14); upperChest.add(jacket1);
  const jacket2 = new THREE.Bone(); jacket2.name = 'Shibahu_JacketA2'; jacket2.position.set(0, -0.06, 0); jacket1.add(jacket2);

  const lThigh = new THREE.Bone(); lThigh.name = 'LeftUpLeg'; lThigh.position.set(0.06, -0.05, 0); hips.add(lThigh);
  const lShin = new THREE.Bone(); lShin.name = 'LeftLeg'; lShin.position.set(0, -0.4, 0); lThigh.add(lShin);

  const allBones = [hips, spine, upperChest, head, leftHand, handFinger, handFinger2, bangs1, bangs2, hari1, hariHub, hariA, hariB, dogtag1, dogtag2, gongpai1, gongpai2, belt1, belt2, jacket1, jacket2, lThigh, lShin];
  const skeleton = new THREE.Skeleton(allBones);
  const spring = createGlbSpringPhysics({
    root,
    skeletons: new Set([skeleton]),
    exclude: new Set([hips, spine, upperChest, head, leftHand, lThigh, lShin]),
    head,
    upperChest,
    spine,
    hips,
    leftHand,
    leftUpperLeg: lThigh,
    leftLowerLeg: lShin,
    height: 1.6,
  });
  assert.ok(spring);

  const restFinger = handFinger.quaternion.clone();
  const restBangs = bangs1.quaternion.clone();
  const restHari = hariA.quaternion.clone();
  const restDogtag = dogtag1.quaternion.clone();
  const restGongpai = gongpai1.quaternion.clone();
  const restBelt = belt1.quaternion.clone();
  const restJacket = jacket1.quaternion.clone();

  // At rest, zero bloat on bangs, belt, and jacket
  for (let i = 0; i < 10; i++) spring.update(1 / 60);
  assert.ok(bangs1.quaternion.angleTo(restBangs) < 1e-4, 'bangs must stay crisp at rest');
  assert.ok(belt1.quaternion.angleTo(restBelt) < 1e-4, 'belt must stay crisp at rest');
  assert.ok(jacket1.quaternion.angleTo(restJacket) < 1e-4, 'jacket must stay crisp at rest');

  // Jolt head/hips/hand and lift thigh: secondary chains sway/deflect while hand finger stays untouched
  head.position.x = 0.25;
  hips.position.x = 0.2;
  leftHand.position.x = -0.65;
  lThigh.rotation.x = -1.2;
  for (let i = 0; i < 6; i++) spring.update(1 / 60);

  assert.ok(handFinger.quaternion.angleTo(restFinger) < 1e-6, 'hand fingers must stay excluded by hand hierarchy');
  assert.ok(bangs1.quaternion.angleTo(restBangs) > 0.04, 'HairFront_Middle must sway naturally');
  assert.ok(hariA.quaternion.angleTo(restHari) > 0.04, 'Bn_m_hariBa back hair must sway naturally');
  assert.ok(dogtag1.quaternion.angleTo(restDogtag) > 0.04, 'Shibahu_Dogtag must sway naturally');
  assert.ok(gongpai1.quaternion.angleTo(restGongpai) > 0.04, 'Bn_m_gongpai must sway naturally');
  assert.ok(belt1.quaternion.angleTo(restBelt) > 0.2, 'Shibahu_Belt must deflect clear of lifted thigh');
});

test('the four built-in outfits follow a forward lift from a retargeted clip', async () => {
  const globals = globalThis as Record<string, unknown>;
  const { self, createImageBitmap } = globals;
  globals.self = globalThis;
  globals.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

  try {
    const bindings = [
      ['lacrimosa', /^Bn_[rl]_qunA_001/],
      ['nanally', /^Bn_[rl]_qunA_001/],
      ['hitori', /^Skirt2[.]001[.][LR][.]001/],
      ['shibahu', /^Shibahu_(Left|Right)LegSub/],
    ] as const;
    const lift = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.28);
    const drive = (leg: 'leftUpperLeg' | 'rightUpperLeg') => playChoreography(compileChoreography({
      name: 'Forward lift', bpm: 120, loop: false, steps: [{ motionId: 'lift-test', beats: 4, transition: 0 }],
    }, new Map([['lift-test', { duration: 2, tracks: [{
      bone: leg, times: [0, 1.5, 2], values: [...lift, ...lift, 0, 0, 0, 1], step: false,
    }] }]])), false);

    for (const [id, clothingName] of bindings) {
      const bytes = fs.readFileSync(path.resolve(`src/assets/avatars/${id}.glb`));
      const avatar = await loadExternalAvatarSource({ name: id, bytes }, false);
      try {
        const panels: THREE.Object3D[] = [];
        avatar.root.traverse((node) => {
          if (clothingName.test(node.userData.name ?? node.name)) panels.push(node);
        });
        assert.equal(panels.length, 2, id);
        const rest = panels.map((panel) => panel.quaternion.clone());
        const positions = panels.map((panel) => panel.getWorldPosition(new THREE.Vector3()));
        const hips = avatar.hips.getWorldPosition(new THREE.Vector3());
        const state = createInitialDanceState();
        const waistband = id === 'hitori' ? avatar.root.getObjectByName('Object_189') as THREE.SkinnedMesh : undefined;
        const vertex = new THREE.Vector3();
        const seamIndices: number[] = [];
        if (waistband) {
          for (let i = 0; i < waistband.geometry.attributes.position.count; i++) {
            waistband.getVertexPosition(i, vertex).applyMatrix4(waistband.matrixWorld);
            if (vertex.y >= hips.y) seamIndices.push(i);
          }
          assert.ok(seamIndices.length > 0, 'the skirt has a waistband above the hips');
        }

        for (const leg of ['leftUpperLeg', 'rightUpperLeg'] as const) {
          const context = createAnimatorContext();
          const play = drive(leg);
          const legRest = avatar[leg].quaternion.clone();
          const side = Math.sign(avatar[leg].getWorldPosition(new THREE.Vector3()).x - hips.x);
          const panelIndex = positions.findIndex((position) => Math.sign(position.x - hips.x) === side);
          const panel = panels[panelIndex];
          assert.ok(panel, id);

          const frame = play(IDLE_AUDIO_FRAME, 1 / 60);
          updateAvatarAnimation(avatar, state, IDLE_AUDIO_FRAME, context, 0, 0, false, 1 / 60, null, frame);
          assert.ok(panel.quaternion.angleTo(rest[panelIndex]) > 0.55, `${id} ${leg} should lift nearby cloth in the first frame`);
          if (waistband) {
            const skinIndices = waistband.geometry.attributes.skinIndex;
            const skinWeights = waistband.geometry.attributes.skinWeight;
            const hipsIndex = waistband.skeleton.bones.findIndex((bone) => bone === avatar.hips);
            for (const index of seamIndices) {
              assert.equal(skinIndices.getX(index), hipsIndex, 'the waist stays anchored to the hips');
              assert.ok(skinWeights.getX(index) > 0.999);
            }
          }
          if (id === 'shibahu') {
            const legDelta = avatar[leg].quaternion.clone().multiply(legRest.invert());
            const clothDelta = panel.quaternion.clone().multiply(rest[panelIndex].clone().invert());
            assert.ok(clothDelta.angleTo(legDelta) < 1e-5, 'the pants helper should match the posed thigh');
          }

          const lowered = play(IDLE_AUDIO_FRAME, 1.999);
          assert.ok(lowered);
          for (let i = 0; i < 120; i++) {
            updateAvatarAnimation(avatar, state, IDLE_AUDIO_FRAME, context, 0, 0, false, 1 / 60, null, lowered);
          }
          assert.ok(panel.quaternion.angleTo(rest[panelIndex]) < 0.15, `${id} ${leg} cloth should settle as the leg lowers`);
          avatar.setQuarterTurns(0);
        }
      } finally {
        avatar.dispose();
      }
    }
  } finally {
    if (self === undefined) delete globals.self;
    else globals.self = self;
    if (createImageBitmap === undefined) delete globals.createImageBitmap;
    else globals.createImageBitmap = createImageBitmap;
  }
});

function sampleRetargetedPose(pose: Partial<Record<MotionBone, THREE.Quaternion>>) {
  const clip: MotionContent = {
    duration: 1,
    tracks: Object.entries(pose).map(([bone, rotation]) => ({
      bone: bone as MotionBone,
      times: [0, 1],
      values: [...rotation, ...rotation],
      step: false,
    })),
  };
  const sequence = compileChoreography({
    name: 'Rig joints', bpm: 120, loop: false, steps: [{ motionId: 'test-pose', beats: 2, transition: 0 }],
  }, new Map([['test-pose', clip]]));
  return playChoreography(sequence, false)(IDLE_AUDIO_FRAME, 1 / 60);
}

function collectWeightedJoints(avatar: PreparedAvatar) {
  const all = new Set<THREE.Bone>();
  const weighted = new Set<THREE.Bone>();
  avatar.root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    for (const joint of mesh.skeleton.bones) all.add(joint);
    for (let vertex = 0; vertex < skinWeight.count; vertex++) {
      let sum = 0;
      for (let component = 0; component < 4; component++) {
        const weight = skinWeight.getComponent(vertex, component);
        const joint = mesh.skeleton.bones[skinIndex.getComponent(vertex, component)];
        assert.ok(Number.isFinite(weight) && weight >= 0 && joint, `${avatar.root.name}: invalid skin influence`);
        sum += weight;
        if (weight > 0) weighted.add(joint);
      }
      assert.ok(Math.abs(sum - 1) < 1e-4, `${avatar.root.name}: skin weights do not sum to one`);
    }
  });
  return { all, weighted };
}

test('the four built-in rigs drive weighted corrections, branching hair, jacket panels, and accessories', async () => {
  const globals = globalThis as Record<string, unknown>;
  const { self, createImageBitmap } = globals;
  globals.self = globalThis;
  globals.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

  const biped = [
    /^Bone-[LR]-(?:ForeArm|Calf|Thigh)-Twist1?_/,
    /^Bn_[lr]_(?:elbow|knee)(?:Avg|Push)_/,
  ];
  const bipedFace = [/^BON_eyelid_up_[LR]_/, /^Bon_colip_[LR]_/, /^Bon_yachi_lo_/];
  const cases = [
    ['lacrimosa', [...biped, /^Bn_[rl]_hand[DU]_001_/, /^Bn_r_callorA_001_/, /^Bn_r_clothD_001_/, /^Bn_m_tieU_001_/, /^Bn_[rl]_piaodai_/, /^Bn_m_gongpai_001_/], bipedFace],
    ['nanally', [...biped, /^Bn_[rl]_upperArmPush_001_/, /^Bn_m_hariB_02_/, /^Bn_l_bear_001_/, /^Bn_l_clothA_001_/], bipedFace],
    ['shibahu', [/^Shibahu_(?:Left|Right)ArmSub_/, /^Shibahu_JacketA1_/, /^Shibahu_Dogtag1_/, /^Shibahu_Tail1_/, /^Shibahu_Ear_(?:Left|Right)1_/], []],
    ['hitori', [/^HairFront_Middle[.]001_/, /^Hoody[.][LR]_/], [/^Eye[.][LR]_/]],
  ] as const;
  const rotate = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
  const folded = sampleRetargetedPose({
    hips: rotate(0.1, 0.38, -0.26), spine: rotate(0.35, 0.45, -0.22), head: rotate(0.33, 0.53, 0.22),
    leftUpperArm: rotate(-0.9, 0.6, 0.5), rightUpperArm: rotate(-0.8, -0.43, -0.5),
    leftLowerArm: rotate(-1.2, 0.17, 0), rightLowerArm: rotate(-1.2, -0.17, 0),
    leftHand: rotate(0.15, 0.95, 0.27), rightHand: rotate(0.15, -0.95, -0.27),
    leftUpperLeg: rotate(-0.9, 0.3, 0.05), rightUpperLeg: rotate(-0.8, -0.28, -0.05),
    leftLowerLeg: rotate(0.87, 0.07, 0), rightLowerLeg: rotate(0.87, -0.07, 0),
    leftFoot: rotate(0.35, 1.1, 0.26), rightFoot: rotate(0.35, -1.1, -0.26),
  });
  const headOnly = sampleRetargetedPose({ head: new THREE.Quaternion() });
  assert.ok(folded && headOnly);

  try {
    for (const [id, secondaryPatterns, facePatterns] of cases) {
      const bytes = fs.readFileSync(path.resolve(`src/assets/avatars/${id}.glb`));
      const avatar = await loadExternalAvatarSource({ name: id, bytes }, false);
      try {
        const { all, weighted } = collectWeightedJoints(avatar);
        assert.equal(avatar.motionSupport, 'full', id);
        assert.equal(avatar.nativeMotionRig?.boneCount, all.size, `${id}: every joint can receive native tracks`);
        assert.equal(avatar.handRig?.fingerCount, 30, `${id}: all fingers must be bound`);
        assert.deepEqual(avatar.motionRig?.bones, MOTION_BONES.filter((bone) => id !== 'hitori' || bone !== 'upperChest'), id);
        const nameOf = (bone: THREE.Bone): string => bone.userData.name ?? bone.name;
        const find = (pattern: RegExp) => {
          const matches = [...weighted].filter((bone) => pattern.test(nameOf(bone)));
          assert.ok(matches.length > 0, `${id}: no weighted joint matches ${pattern}`);
          return matches;
        };
        const state = createInitialDanceState();
        const context = createAnimatorContext();
        for (let i = 0; i < 100; i++) updateAvatarAnimation(avatar, state, IDLE_AUDIO_FRAME, context, 0, 0, false, 1 / 60, null, headOnly);
        const secondary = [...new Set(secondaryPatterns.flatMap(find))].map((bone) => ({
          bone, rest: bone.quaternion.clone(), peak: 0,
        }));
        const faces = facePatterns.flatMap(find).map((bone) => ({ bone, rest: bone.position.clone() }));
        const legRest = avatar.leftUpperLeg.quaternion.clone();
        for (let i = 0; i < 12; i++) {
          updateAvatarAnimation(avatar, state, IDLE_AUDIO_FRAME, context, 0, 0, false, 1 / 60, null, folded);
          for (const binding of secondary) binding.peak = Math.max(binding.peak, binding.bone.quaternion.angleTo(binding.rest));
        }
        assert.ok(avatar.leftUpperLeg.quaternion.angleTo(legRest) > 0.5, `${id}: the test must raise a leg`);
        for (const { bone, peak } of secondary) assert.ok(peak > 0.02, `${id}: ${nameOf(bone)} must respond to the pose`);
        avatar.applyFacePose?.('surprised', true, 0.4, 0.3, 1 / 30, { active: true, amplitude: 0.8, aa: 1, ee: 0, ih: 0, ou: 0, oh: 0 });
        for (const { bone, rest } of faces) assert.ok(bone.position.distanceTo(rest) > 1e-4, `${id}: ${nameOf(bone)} must respond to face animation`);

        updateAvatarAnimation(avatar, state, IDLE_AUDIO_FRAME, context, 0, 0, false, 1 / 60, null, headOnly);
        assert.ok(avatar.leftUpperLeg.quaternion.clone().normalize().angleTo(legRest.normalize()) < 1e-5,
          `${id}: an unkeyed leg must clear the previous clip's pose`);
        const elbow = avatar.rightLowerArm.getWorldPosition(new THREE.Vector3());
        const shoulder = avatar.rightUpperArm.getWorldPosition(new THREE.Vector3());
        assert.ok(elbow.y < shoulder.y - 0.06, `${id}: an unkeyed arm returns to a relaxed pose`);
        for (let i = 0; i < 100; i++) updateAvatarAnimation(avatar, state, IDLE_AUDIO_FRAME, context, 0, 0, false, 1 / 60, null, headOnly);
        avatar.root.updateMatrixWorld(true);
        for (const bone of all) assert.ok(bone.matrixWorld.elements.every(Number.isFinite), `${id}: ${nameOf(bone)} has an invalid transform`);
        for (const { bone, rest } of secondary) assert.ok(bone.quaternion.angleTo(rest) < 0.03, `${id}: ${nameOf(bone)} must settle at rest`);
      } finally {
        avatar.dispose();
      }
    }
  } finally {
    if (self === undefined) delete globals.self;
    else globals.self = self;
    if (createImageBitmap === undefined) delete globals.createImageBitmap;
    else globals.createImageBitmap = createImageBitmap;
  }
});

test('native clip bindings follow clip switches, missing tracks, blend-out and reset', () => {
  const bone = new THREE.Bone();
  bone.name = 'Head';
  const rig = createNativeMotionRig(new Set([new THREE.Skeleton([bone])]));
  const track = new THREE.LinearInterpolant(new Float32Array([0, 1]), new Float32Array([0, 0, 0, 2, 0, 0]), 3);
  const clip = (name: string) => ({
    duration: 1, trackCount: 1, rotTracks: new Map(), posTracks: new Map([[name, track]]),
  });
  const first = clip('Head');
  assert.equal(rig.apply(first, 0.5, 0), true);
  assert.equal(bone.position.x, 1);
  assert.equal(rig.apply(clip('Missing'), 1, 0), false);
  assert.equal(bone.position.x, 1);
  assert.equal(rig.apply(first, 0.75, 0), true);
  assert.equal(bone.position.x, 1.5);
  rig.apply(null, 0, 1 / 60);
  assert.ok(bone.position.x > 0 && bone.position.x < 1.5);
  rig.apply(first, 0.25, 0);
  assert.equal(bone.position.x, 0.5);
  rig.reset();
  assert.equal(bone.position.x, 0);
  rig.apply(clip('Head'), 1, 0);
  assert.equal(bone.position.x, 2);
});
