import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { openCompanionDatabase } from '../../desktop/companion-db.mjs';
import { validateMotionTracks } from '../../desktop/motion-format.mjs';
import { createMotionStore } from '../../desktop/motion-store.mjs';
import { BUILTIN_MOTION_CLIPS } from './builtInMotions';
import { compileChoreography, playChoreography } from './choreography';
import { loadExternalAvatarSource, type PreparedAvatar } from './externalAvatar';
import { createEmbeddedAnimationController } from './embeddedMotion';
import { createFootIkSolver } from './footIk';
import { parseNativeMotionBinary } from './nativeMotion';
import { IDLE_AUDIO_FRAME } from '../utils/musicTelemetry';
import { createHandPoseRig, resolveActionHandPoses } from './handPoses';
import { createIdleDirectorState, stepIdleDirector } from './idleDirector';
import { inspectMotionFile } from './motionImport';
import { ACTION_POSES, PRESET_ACTIONS } from './presetActions';
import { createGlbSpringPhysics } from './springPhysics';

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
