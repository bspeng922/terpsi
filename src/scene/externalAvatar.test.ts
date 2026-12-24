import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGlbFacePose } from './avatarFace';
import { prepareAvatarTextures } from './avatarTextures';
import { createRigRetargeter, loadExternalAvatarSource } from './externalAvatar';
import { ACTION_POSES, type PoseTargets } from './presetActions';
import { createGlbSpringPhysics } from './springPhysics';

function makeDefaultPose(): PoseTargets {
  return {
    hipsYOffset: 0,
    hipsX: 0,
    hipsRotY: 0,
    hipsRotZ: 0,
    spineRotX: 0,
    spineRotY: 0,
    spineRotZ: 0,
    headRotX: 0,
    headRotY: 0,
    headRotZ: 0,
    leftArmX: 0,
    leftArmZ: 0.22,
    leftForearmX: -0.2,
    rightArmX: 0,
    rightArmZ: -0.22,
    rightForearmX: -0.2,
    leftLegX: 0,
    leftLegZ: 0.035,
    leftKneeX: 0,
    rightLegX: 0,
    rightLegZ: -0.035,
    rightKneeX: 0,
    spinRoot: false,
  };
}

function buildSyntheticVrmRig(vrm0: boolean) {
  const root = new THREE.Group();
  const modelScene = new THREE.Group();
  if (vrm0) modelScene.rotation.y = Math.PI;
  root.add(modelScene);

  // Build normalized bones in modelScene local coordinates (VRM0 faces -Z, VRM1 faces +Z)
  const dir = vrm0 ? -1 : 1; // +dir = anatomical left X; facing = +dir Z
  const hips = new THREE.Object3D();
  hips.position.set(0, 0.9, 0);
  modelScene.add(hips);

  const spine = new THREE.Object3D();
  spine.position.set(0, 0.2, 0);
  hips.add(spine);

  const head = new THREE.Object3D();
  head.position.set(0, 0.35, 0);
  spine.add(head);

  const anatLeftUpper = new THREE.Object3D();
  anatLeftUpper.position.set(dir * 0.16, 0.22, 0);
  spine.add(anatLeftUpper);
  const anatLeftLower = new THREE.Object3D();
  anatLeftLower.position.set(dir * 0.25, 0, 0); // T-pose along X
  anatLeftUpper.add(anatLeftLower);
  const anatLeftHand = new THREE.Object3D();
  anatLeftHand.position.set(dir * 0.25, 0, 0);
  anatLeftLower.add(anatLeftHand);

  const anatRightUpper = new THREE.Object3D();
  anatRightUpper.position.set(-dir * 0.16, 0.22, 0);
  spine.add(anatRightUpper);
  const anatRightLower = new THREE.Object3D();
  anatRightLower.position.set(-dir * 0.25, 0, 0); // T-pose along -X
  anatRightUpper.add(anatRightLower);
  const anatRightHand = new THREE.Object3D();
  anatRightHand.position.set(-dir * 0.25, 0, 0);
  anatRightLower.add(anatRightHand);

  const anatLeftThigh = new THREE.Object3D();
  anatLeftThigh.position.set(dir * 0.1, -0.05, 0);
  hips.add(anatLeftThigh);
  const anatLeftShin = new THREE.Object3D();
  anatLeftShin.position.set(0, -0.4, 0);
  anatLeftThigh.add(anatLeftShin);

  const anatRightThigh = new THREE.Object3D();
  anatRightThigh.position.set(-dir * 0.1, -0.05, 0);
  hips.add(anatRightThigh);
  const anatRightShin = new THREE.Object3D();
  anatRightShin.position.set(0, -0.4, 0);
  anatRightThigh.add(anatRightShin);

  root.updateMatrixWorld(true);

  // Screen-left (-X in +Z facing space) vs Screen-right (+X)
  const leftUpperArm = anatLeftUpper.getWorldPosition(new THREE.Vector3()).x <= anatRightUpper.getWorldPosition(new THREE.Vector3()).x
    ? anatLeftUpper
    : anatRightUpper;
  const rightUpperArm = leftUpperArm === anatLeftUpper ? anatRightUpper : anatLeftUpper;
  const leftLowerArm = leftUpperArm === anatLeftUpper ? anatLeftLower : anatRightLower;
  const rightLowerArm = leftUpperArm === anatLeftUpper ? anatRightLower : anatLeftLower;
  const leftHand = leftUpperArm === anatLeftUpper ? anatLeftHand : anatRightHand;
  const rightHand = leftUpperArm === anatLeftUpper ? anatRightHand : anatLeftHand;

  const leftUpperLeg = anatLeftThigh.getWorldPosition(new THREE.Vector3()).x <= anatRightThigh.getWorldPosition(new THREE.Vector3()).x
    ? anatLeftThigh
    : anatRightThigh;
  const rightUpperLeg = leftUpperLeg === anatLeftThigh ? anatRightThigh : anatLeftThigh;
  const leftLowerLeg = leftUpperLeg === anatLeftThigh ? anatLeftShin : anatRightShin;
  const rightLowerLeg = leftUpperLeg === anatLeftThigh ? anatRightShin : anatLeftShin;

  const applyPose = createRigRetargeter(root, {
    hips,
    spine,
    head,
    leftUpperArm,
    leftLowerArm,
    rightUpperArm,
    rightLowerArm,
    leftUpperLeg,
    leftLowerLeg,
    rightUpperLeg,
    rightLowerLeg,
  });

  return { root, head, rightUpperArm, rightLowerArm, rightHand, leftUpperArm, leftHand, applyPose };
}

for (const isVrm0 of [true, false]) {
  const label = isVrm0 ? 'VRM 0.0' : 'VRM 1.0';

  test(`${label} retargeting drops T-pose arms down cleanly at rest`, () => {
    const rig = buildSyntheticVrmRig(isVrm0);
    const restPose = makeDefaultPose();
    for (let i = 0; i < 60; i++) rig.applyPose(restPose, 12, 0.05);
    rig.root.updateMatrixWorld(true);

    const shoulder = rig.rightUpperArm.getWorldPosition(new THREE.Vector3());
    const elbow = rig.rightLowerArm.getWorldPosition(new THREE.Vector3());
    const hand = rig.rightHand.getWorldPosition(new THREE.Vector3());

    // Arms must hang straight down below shoulders and slightly forward, never horizontal or behind head
    assert.ok(elbow.y < shoulder.y - 0.2, `elbow y=${elbow.y} should be well below shoulder y=${shoulder.y}`);
    assert.ok(hand.y < elbow.y - 0.2, `hand y=${hand.y} should be well below elbow y=${elbow.y}`);
    assert.ok(hand.z >= shoulder.z - 0.02, `hand z=${hand.z} should point slightly forward/neutral, not behind`);
  });

  test(`${label} retargeting keeps salute, shy_cover, and wave hands in front of or beside head — never behind`, () => {
    const rig = buildSyntheticVrmRig(isVrm0);
    const ctx = { p: 0.4, half: 0.2, bass: 0.3, mid: 0.3, high: 0.3, energy: 0.4, lookX: 0, lookY: 0 };

    for (const action of ['salute', 'shy_cover', 'wave', 'bow'] as const) {
      const target = { ...makeDefaultPose(), ...ACTION_POSES[action](ctx) };
      for (let i = 0; i < 60; i++) rig.applyPose(target, 14, 0.05);
      rig.root.updateMatrixWorld(true);

      const headPos = rig.head.getWorldPosition(new THREE.Vector3());
      const lHandPos = rig.leftHand.getWorldPosition(new THREE.Vector3());
      const rHandPos = rig.rightHand.getWorldPosition(new THREE.Vector3());

      if (action === 'wave') {
        assert.ok(rHandPos.x > 0.25, `wave right hand should be on screen-right (+X), got x=${rHandPos.x}`);
        assert.ok(rHandPos.y > headPos.y - 0.2, `wave right hand should be raised, got y=${rHandPos.y}`);
        assert.ok(rHandPos.z >= headPos.z - 0.05, `wave hand must not go behind head: handZ=${rHandPos.z}, headZ=${headPos.z}`);
      } else {
        assert.ok(
          rHandPos.z > headPos.z - 0.02 && lHandPos.z >= headPos.z - 0.06,
          `${action} hands must stay forward of head: Lz=${lHandPos.z}, Rz=${rHandPos.z}, headZ=${headPos.z}`,
        );
      }
    }
  });
}

function avatarFixture(skinned: boolean, externalImage = false) {
  // A static scene node named Head must not be mistaken for a skin joint.
  const nodes: { name: string; translation?: number[]; mesh?: number; skin?: number; children?: number[] }[] = [
    { name: 'RootNode', children: skinned ? [1, 2] : [1] },
    { name: 'Head', mesh: 0, ...(skinned ? { skin: 0 } : {}) },
  ];
  if (skinned) {
    nodes.push(
      { name: 'Character_Hips_00', children: [3, 9, 11] },
      { name: 'Character_Spine_01', translation: [0, 0.3, 0], children: [4, 5, 7] },
      { name: 'Character_Head_05', translation: [0, 0.45, 0] },
      { name: 'Character_LeftArm_0100', translation: [-0.15, 0.24, 0], children: [6] },
      { name: 'Character_LeftForeArm_0101', translation: [-0.24, 0, 0] },
      { name: 'Character_RightArm_0165', translation: [0.15, 0.24, 0], children: [8] },
      { name: 'Character_RightForeArm_0166', translation: [0.24, 0, 0] },
      { name: 'Character_LeftUpLeg_0189', translation: [-0.1, -0.4, 0], children: [10] },
      { name: 'Character_LeftLeg_0190', translation: [0, -0.4, 0] },
      { name: 'Character_RightUpLeg_0193', translation: [0.1, -0.4, 0], children: [12] },
      { name: 'Character_RightLeg_0194', translation: [0, -0.4, 0] },
    );
  }
  const binary = Buffer.alloc(skinned ? 96 : 36);
  [-0.25, 0, 0, 0.25, 0, 0, 0, 1, 0].forEach((value, index) => binary.writeFloatLE(value, index * 4));
  if (skinned) for (const offset of [48, 64, 80]) binary.writeFloatLE(1, offset);
  const accessors = [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-0.25, 0, 0], max: [0.25, 1, 0] }];
  const bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: 36 }];
  if (skinned) {
    const skinAccessors = [
      { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
    ];
    const skinViews = [
      { buffer: 0, byteOffset: 36, byteLength: 12 },
      { buffer: 0, byteOffset: 48, byteLength: 48 },
    ];
    bufferViews.push(...skinViews);
    const json = { accessors: [...accessors, ...skinAccessors], skins: [{ joints: Array.from({ length: 11 }, (_, i) => i + 2) }] };
    return makeGlb(binary, {
      ...json, bufferViews, nodes,
      meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } }] }],
    });
  }
  return makeGlb(binary, {
    accessors, bufferViews, nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    images: externalImage ? [{ uri: 'texture.png' }] : [],
  });
}

function makeGlb(binary: Buffer, model: object): Uint8Array {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    buffers: [{ byteLength: binary.length }],
    ...model,
  });
  const content = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + content.length + binary.length, 8);
  header.writeUInt32LE(content.length, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binary.length, 0);
  binHeader.write('BIN\0', 4);
  return Buffer.concat([header, content, binHeader, binary]);
}

test('prepared GLB binds prefixed skin joints and drives both arms and legs', async () => {
  const rig = await loadExternalAvatarSource({ name: 'rig.glb', bytes: avatarFixture(true) }, false);
  try {
    assert.equal(rig.motionSupport, 'full');
    assert.equal(rig.head.name, 'Character_Head_05');
    assert.equal(rig.hips.name, 'Character_Hips_00');
    const joints = [rig.leftUpperArm, rig.rightUpperArm, rig.leftLowerArm, rig.rightLowerArm,
      rig.leftUpperLeg, rig.rightUpperLeg, rig.leftLowerLeg, rig.rightLowerLeg];
    const rest = joints.map((joint) => joint.quaternion.clone());
    rig.applyRetargetedPose!({
      ...makeDefaultPose(), leftLegX: 0.3, rightLegX: -0.3, leftKneeX: 0.3, rightKneeX: 0.3,
    }, 20, 0.1);
    assert.ok(joints.every((joint, i) => joint.quaternion.angleTo(rest[i]) > 0.05));
  } finally {
    rig.dispose();
  }
});

test('prepared GLB shows a static model without inventing a skeleton and applies its saved orientation', async () => {
  const rig = await loadExternalAvatarSource({ name: 'static.glb', bytes: avatarFixture(false), quarterTurns: 1 }, false);
  try {
    assert.equal(rig.motionSupport, 'static');
    assert.ok(!rig.hips.parent && !rig.head.parent);
    const size = new THREE.Box3().setFromObject(rig.root).getSize(new THREE.Vector3());
    assert.ok(size.x < 0.001 && size.z > 0.5);
    assert.ok(Math.abs(size.y - 1.62) < 0.001);
  } finally {
    rig.dispose();
  }
});

test('the prepared rig keeps the loaded resources live until it is disposed', async () => {
  const rig = await loadExternalAvatarSource({ name: 'rig.glb', bytes: avatarFixture(true) }, false);
  const mesh = rig.root.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
  const geometryDisposed = { count: 0 };
  const materialDisposed = { count: 0 };
  try {
    assert.ok(mesh && !Array.isArray(mesh.material));
    mesh.geometry.addEventListener('dispose', () => { geometryDisposed.count++; });
    mesh.material.addEventListener('dispose', () => { materialDisposed.count++; });
    assert.ok(mesh.geometry.getAttribute('position').count > 0);
    assert.equal(geometryDisposed.count, 0);
    assert.equal(materialDisposed.count, 0);
  } finally {
    rig.dispose();
  }
  assert.equal(geometryDisposed.count, 1);
  assert.equal(materialDisposed.count, 1);
});

test('quarter turns reuse a mounted GLB and keep screen-side motion bindings', async () => {
  const rig = await loadExternalAvatarSource({ name: 'rig.glb', bytes: avatarFixture(true) }, false);
  try {
    const skin = rig.root.getObjectByProperty('isSkinnedMesh', true);
    const left = rig.leftUpperArm;
    const right = rig.rightUpperArm;
    const target = new THREE.Vector3();
    assert.ok(skin);
    rig.applyRetargetedPose!(makeDefaultPose(), 20, 0.1);

    rig.setQuarterTurns(2);
    assert.equal(rig.root.getObjectByProperty('isSkinnedMesh', true), skin);
    assert.equal(rig.leftUpperArm, right);
    assert.equal(rig.rightUpperArm, left);
    assert.equal(rig.motionSupport, 'full');
    for (let i = 0; i < 30; i++) rig.applyRetargetedPose!(makeDefaultPose(), 20, 0.1);
    const shoulder = rig.leftUpperArm.getWorldPosition(target).clone();
    assert.ok(shoulder.x < 0);
    assert.ok(rig.leftLowerArm.getWorldPosition(target).y < shoulder.y - 0.2);

    rig.setQuarterTurns(0);
    assert.equal(rig.leftUpperArm, left);
    assert.equal(rig.rightUpperArm, right);
  } finally {
    rig.dispose();
  }
});

test('avatar preparation rejects external textures before decoding', async () => {
  await assert.rejects(
    loadExternalAvatarSource({ name: 'external.glb', bytes: avatarFixture(false, true) }, false),
    /引用了外部贴图或缓冲区/,
  );
});

test('LegSub shorts helper tracks flipped-rest thigh bones and guards inner-thigh crossing', () => {
  const rig = buildSyntheticVrmRig(false);
  const hips = rig.root.children[0].children[0];
  // In buildSyntheticVrmRig(false), anatRightThigh (children[2]) sits at screen-left (-X) and anatLeftThigh (children[1]) at screen-right (+X)
  const screenLeftLeg = hips.children[2];
  const screenRightLeg = hips.children[1];
  const leftLegSub = new THREE.Object3D();
  leftLegSub.position.set(-0.1, -0.05, -0.01);
  hips.add(leftLegSub);
  const bones = {
    hips,
    spine: hips.children[0],
    head: rig.head,
    leftUpperArm: rig.leftUpperArm,
    leftLowerArm: rig.leftUpperArm.children[0],
    rightUpperArm: rig.rightUpperArm,
    rightLowerArm: rig.rightUpperArm.children[0],
    leftUpperLeg: screenLeftLeg,
    leftLowerLeg: screenLeftLeg.children[0],
    rightUpperLeg: screenRightLeg,
    rightLowerLeg: screenRightLeg.children[0],
    leftLegSub,
  };
  const applyPose = createRigRetargeter(rig.root, bones);
  const restSub = leftLegSub.quaternion.clone();

  // Attempt inward-crossing thighs (-0.15) and deep forward leg lift (-1.1)
  const pose: PoseTargets = {
    ...makeDefaultPose(),
    leftLegX: -1.1,
    leftLegZ: -0.15,
    rightLegZ: 0.15,
  };
  for (let i = 0; i < 40; i++) applyPose(pose, 20, 0.05);
  rig.root.updateMatrixWorld(true);

  const shinPos = bones.leftLowerLeg.getWorldPosition(new THREE.Vector3());
  const hipPos = bones.leftUpperLeg.getWorldPosition(new THREE.Vector3());
  assert.ok(shinPos.x < hipPos.x - 0.01, `thigh clearance guard must prevent inward crossing: shin.x=${shinPos.x}, hip.x=${hipPos.x}`);
  assert.ok(leftLegSub.quaternion.angleTo(restSub) > 0.5, 'leftLegSub helper bone must rotate with thigh swing');
});

function buildNamedSkeletonGlb(names: {
  hips: string; spine: string; chest: string; upperChest?: string; neck: string; head: string;
  lShoulder: string; rShoulder: string; lArm: string; rArm: string; lForearm: string; rForearm: string;
  lHand: string; rHand: string; lFinger1: string; lFinger2: string; lFinger3: string;
  leftThumb?: readonly [string, string, string];
  lLeg: string; rLeg: string; lKnee: string; rKnee: string; lFoot: string; rFoot: string; lToe: string; rToe: string;
}): Uint8Array {
  const nodes: { name: string; translation?: number[]; mesh?: number; skin?: number; children?: number[] }[] = [
    { name: 'RootNode', children: [1, 2] },
    { name: 'BodyMesh', mesh: 0, skin: 0 },
  ];
  const add = (name: string, translation: number[], children?: number[]) => {
    const idx = nodes.length;
    nodes.push({ name, translation, ...(children ? { children } : {}) });
    return idx;
  };
  // Build bottom-up or reserve indices sequentially:
  const hipsIdx = 2;
  const spineIdx = 3;
  const chestIdx = 4;
  const upperIdx = names.upperChest ? 5 : -1;
  const base = names.upperChest ? 6 : 5;
  const neckIdx = base;
  const headIdx = base + 1;
  const lShIdx = base + 2;
  const lArmIdx = base + 3;
  const lForIdx = base + 4;
  const lHandIdx = base + 5;
  const lF1Idx = base + 6;
  const lF2Idx = base + 7;
  const lF3Idx = base + 8;
  const rShIdx = base + 9;
  const rArmIdx = base + 10;
  const rForIdx = base + 11;
  const rHandIdx = base + 12;
  const lLegIdx = base + 13;
  const lKneeIdx = base + 14;
  const lFootIdx = base + 15;
  const lToeIdx = base + 16;
  const rLegIdx = base + 17;
  const rKneeIdx = base + 18;
  const rFootIdx = base + 19;
  const rToeIdx = base + 20;

  add(names.hips, [0, 0.9, 0], [spineIdx, lLegIdx, rLegIdx]);
  add(names.spine, [0, 0.18, 0], [chestIdx]);
  const upperParentKids = [neckIdx, lShIdx, rShIdx];
  if (names.upperChest) {
    add(names.chest, [0, 0.16, 0], [upperIdx]);
    add(names.upperChest, [0, 0.14, 0], upperParentKids);
  } else {
    add(names.chest, [0, 0.18, 0], upperParentKids);
  }
  add(names.neck, [0, 0.12, 0], [headIdx]);
  add(names.head, [0, 0.12, 0]);
  add(names.lShoulder, [-0.08, 0.08, 0], [lArmIdx]);
  add(names.lArm, [-0.1, 0, 0], [lForIdx]);
  add(names.lForearm, [-0.22, 0, 0], [lHandIdx]);
  add(names.lHand, [-0.2, 0, 0], [lF1Idx]);
  add(names.lFinger1, [-0.04, 0, 0], [lF2Idx]);
  add(names.lFinger2, [-0.03, 0, 0], [lF3Idx]);
  add(names.lFinger3, [-0.02, 0, 0]);
  add(names.rShoulder, [0.08, 0.08, 0], [rArmIdx]);
  add(names.rArm, [0.1, 0, 0], [rForIdx]);
  add(names.rForearm, [0.22, 0, 0], [rHandIdx]);
  add(names.rHand, [0.2, 0, 0]);
  add(names.lLeg, [-0.1, -0.05, 0], [lKneeIdx]);
  add(names.lKnee, [0, -0.4, 0], [lFootIdx]);
  add(names.lFoot, [0, -0.4, 0], [lToeIdx]);
  add(names.lToe, [0, -0.05, 0.12]);
  add(names.rLeg, [0.1, -0.05, 0], [rKneeIdx]);
  add(names.rKnee, [0, -0.4, 0], [rFootIdx]);
  add(names.rFoot, [0, -0.4, 0], [rToeIdx]);
  add(names.rToe, [0, -0.05, 0.12]);
  if (names.leftThumb) {
    const thumbIndex = nodes.length;
    nodes[lHandIdx].children?.push(thumbIndex);
    add(names.leftThumb[0], [-0.025, -0.025, 0.025], [thumbIndex + 1]);
    add(names.leftThumb[1], [-0.025, 0, 0], [thumbIndex + 2]);
    add(names.leftThumb[2], [-0.02, 0, 0]);
  }

  const binary = Buffer.alloc(96);
  [-0.25, 0, 0, 0.25, 0, 0, 0, 1.6, 0].forEach((value, index) => binary.writeFloatLE(value, index * 4));
  for (const offset of [48, 64, 80]) binary.writeFloatLE(1, offset);
  const jointCount = nodes.length - 2;
  return makeGlb(binary, {
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-0.25, 0, 0], max: [0.25, 1.6, 0] },
      { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 12 },
      { buffer: 0, byteOffset: 48, byteLength: 48 },
    ],
    skins: [{ joints: Array.from({ length: jointCount }, (_, i) => i + hipsIdx) }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } }] }],
  });
}

test('UE4/UE5 Mannequin and MMD Japanese GLB skeletons bind full humanoid chains and fingers', async () => {
  const ueGlb = buildNamedSkeletonGlb({
    hips: 'pelvis', spine: 'spine_01', chest: 'spine_02', upperChest: 'spine_03', neck: 'neck_01', head: 'head',
    lShoulder: 'clavicle_l', rShoulder: 'clavicle_r', lArm: 'upperarm_l', rArm: 'upperarm_r',
    lForearm: 'lowerarm_l', rForearm: 'lowerarm_r', lHand: 'hand_l', rHand: 'hand_r',
    lFinger1: 'index_01_l', lFinger2: 'index_02_l', lFinger3: 'index_03_l',
    lLeg: 'thigh_l', rLeg: 'thigh_r', lKnee: 'calf_l', rKnee: 'calf_r',
    lFoot: 'foot_l', rFoot: 'foot_r', lToe: 'ball_l', rToe: 'ball_r',
  });
  const ueRig = await loadExternalAvatarSource({ name: 'ue_mannequin.glb', bytes: ueGlb }, false);
  try {
    assert.equal(ueRig.motionSupport, 'full');
    assert.equal(ueRig.spine.userData.name ?? ueRig.spine.name, 'spine_01');
    assert.equal(ueRig.chest?.userData.name ?? ueRig.chest?.name, 'spine_02');
    assert.equal(ueRig.upperChest?.userData.name ?? ueRig.upperChest?.name, 'spine_03');
    assert.equal(ueRig.leftToes?.userData.name ?? ueRig.leftToes?.name, 'ball_l');
    assert.equal(ueRig.rightToes?.userData.name ?? ueRig.rightToes?.name, 'ball_r');
    assert.equal(ueRig.handRig?.fingerCount, 3);
  } finally {
    ueRig.dispose();
  }

  const mmdGlb = buildNamedSkeletonGlb({
    hips: 'センター', spine: '上半身', chest: '上半身２', neck: '首', head: '頭',
    lShoulder: '左肩', rShoulder: '右肩', lArm: '左腕', rArm: '右腕',
    lForearm: '左ひじ', rForearm: '右ひじ', lHand: '左手首', rHand: '右手首',
    lFinger1: '左人差し指１', lFinger2: '左人差し指２', lFinger3: '左人差し指３',
    leftThumb: ['左親指０', '左親指１', '左親指２'],
    lLeg: '左足', rLeg: '右足', lKnee: '左ひざ', rKnee: '右ひざ',
    lFoot: '左足首', rFoot: '右足首', lToe: '左つま先', rToe: '右つま先',
  });
  const mmdRig = await loadExternalAvatarSource({ name: 'mmd_jp.glb', bytes: mmdGlb }, false);
  try {
    assert.equal(mmdRig.motionSupport, 'full');
    assert.equal(mmdRig.hips.userData.name ?? mmdRig.hips.name, 'センター');
    assert.equal(mmdRig.chest?.userData.name ?? mmdRig.chest?.name, '上半身２');
    assert.equal(mmdRig.leftToes?.userData.name ?? mmdRig.leftToes?.name, '左つま先');
    assert.equal(mmdRig.handRig?.fingerCount, 6);
  } finally {
    mmdRig.dispose();
  }
});

test('Blender .L/.R VRM-named GLB skeletons bind full leg chains, foot IK, spring chains, and facial bones', async () => {
  const blenderGlb = buildNamedSkeletonGlb({
    hips: 'Hips', spine: 'Spine', chest: 'Chest', upperChest: 'UpperChest', neck: 'Neck', head: 'Head',
    lShoulder: 'Shoulder.L', rShoulder: 'Shoulder.R', lArm: 'UpperArm.L', rArm: 'UpperArm.R',
    lForearm: 'LowerArm.L', rForearm: 'LowerArm.R', lHand: 'Hand.L', rHand: 'Hand.R',
    lFinger1: 'Index.01.L', lFinger2: 'Index.02.L', lFinger3: 'Index.03.L',
    lLeg: 'UpperLeg.L', rLeg: 'UpperLeg.R', lKnee: 'LowerLeg.L', rKnee: 'LowerLeg.R',
    lFoot: 'Foot.L', rFoot: 'Foot.R', lToe: 'Toe.L', rToe: 'Toe.R',
  });
  const rig = await loadExternalAvatarSource({ name: 'blender_rig.glb', bytes: blenderGlb }, false);
  try {
    assert.equal(rig.motionSupport, 'full');
    assert.equal(rig.leftUpperLeg.userData.name ?? rig.leftUpperLeg.name, 'UpperLeg.L');
    assert.equal(rig.rightUpperLeg.userData.name ?? rig.rightUpperLeg.name, 'UpperLeg.R');
    assert.equal(rig.leftLowerLeg.userData.name ?? rig.leftLowerLeg.name, 'LowerLeg.L');
    assert.equal(rig.rightLowerLeg.userData.name ?? rig.rightLowerLeg.name, 'LowerLeg.R');
    assert.ok(rig.footIk, 'footIk must be enabled for Blender UpperLeg/LowerLeg rigs');
    assert.ok(rig.motionRig?.bones.includes('leftUpperLeg') && rig.motionRig?.bones.includes('rightLowerLeg'));
  } finally {
    rig.dispose();
  }
});

test('spring physics ignores single-bone human ears while keeping animal ear chains, beards, locks, and floppy caps', () => {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 1.3, 0);
  hips.add(head);
  root.add(hips);

  const rigidEar = new THREE.Bone();
  rigidEar.name = 'Ear.L';
  rigidEar.position.set(0.15, 0, 0);
  head.add(rigidEar);

  const catEar1 = new THREE.Bone();
  catEar1.name = 'Ear.01.R';
  catEar1.position.set(-0.08, 0.14, 0);
  const catEar2 = new THREE.Bone();
  catEar2.name = 'Ear.02.R';
  catEar2.position.set(-0.03, 0.08, 0);
  catEar1.add(catEar2);
  head.add(catEar1);

  const beard = new THREE.Bone();
  beard.name = 'Beard.Centre.01';
  beard.position.set(0, -0.1, 0.12);
  const beard2 = new THREE.Bone();
  beard2.name = 'Beard.Centre.02';
  beard2.position.set(0, -0.08, 0.01);
  beard.add(beard2);
  head.add(beard);

  const cap1 = new THREE.Bone();
  cap1.name = 'Cap.01';
  cap1.position.set(0, 0.15, 0);
  const cap2 = new THREE.Bone();
  cap2.name = 'Cap.02';
  cap2.position.set(0, 0.1, -0.06);
  cap1.add(cap2);
  head.add(cap1);

  const skeleton = new THREE.Skeleton([hips, head, rigidEar, catEar1, catEar2, beard, beard2, cap1, cap2]);
  const exclude = new Set<THREE.Object3D>([hips, head]);
  const spring = createGlbSpringPhysics({ root, skeletons: new Set([skeleton]), exclude, head, hips, height: 1.62 });
  assert.ok(spring);
  // Expect 3 chains: catEar1->catEar2, beard->beard2, cap2 (rigidEar and cap1 excluded)
  assert.equal(spring.chainCount, 3);
});

test('GLB face pose drives Blender Lid/Brow/LipCorner/Jaw bones', () => {
  const head = new THREE.Bone();
  const eyeL = new THREE.Bone(); eyeL.position.set(0.05, 0, 0.1); head.add(eyeL);
  const eyeR = new THREE.Bone(); eyeR.position.set(-0.05, 0, 0.1); head.add(eyeR);
  const lidUpperL = new THREE.Bone(); lidUpperL.position.set(0.05, 0, 0.1); head.add(lidUpperL);
  const browInnerL = new THREE.Bone(); browInnerL.position.set(0.04, 0.04, 0.1); head.add(browInnerL);
  const lipCornerL = new THREE.Bone(); lipCornerL.position.set(0.03, -0.05, 0.1); head.add(lipCornerL);
  const jaw = new THREE.Bone(); jaw.position.set(0, -0.06, 0.06); head.add(jaw);
  head.updateMatrixWorld(true);

  const restLid = lidUpperL.quaternion.clone();
  const restJaw = jaw.quaternion.clone();
  const restBrowY = browInnerL.position.y;
  const restLipY = lipCornerL.position.y;

  const map = new Map<string, THREE.Object3D>([
    ['eyel', eyeL], ['eyer', eyeR],
    ['lidupperl', lidUpperL],
    ['browinnerl', browInnerL],
    ['lipcornerl', lipCornerL],
    ['jaw', jaw],
  ]);
  const applyFace = createGlbFacePose(map);
  assert.ok(applyFace);
  applyFace('excited', true, 0, 0, 0.05);
  assert.ok(lidUpperL.quaternion.angleTo(restLid) > 0.05, 'upper eyelid must pivot on blink');
  assert.ok(jaw.quaternion.angleTo(restJaw) > 0.02, 'jaw must pivot open when excited');
  assert.ok(browInnerL.position.y > restBrowY + 0.001, 'brow must lift when excited');

  applyFace('happy', false, 0, 0, 0.05);
  assert.ok(lipCornerL.position.y > restLipY + 0.0005, 'lip corner must lift on smile');
});

test('uploaded textures recover from their original bytes and release pending images on avatar change', async () => {
  class Bitmap {
    width = 256;
    close() { this.width = 0; }
  }
  const globals = globalThis as Record<string, unknown>;
  const { ImageBitmap, createImageBitmap } = globals;
  const original = new Bitmap();
  const shared = new Bitmap();
  const texture = new THREE.Texture(original);
  const sharedA = new THREE.Texture(shared);
  const sharedB = new THREE.Texture(shared);
  const decoded: Bitmap[] = [];
  const bytes = new Uint8Array([12, 34, 56]);
  globals.ImageBitmap = Bitmap;
  globals.createImageBitmap = async (blob: Blob, options: ImageBitmapOptions) => {
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
    assert.deepEqual(options, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const bitmap = new Bitmap();
    decoded.push(bitmap);
    return bitmap;
  };
  try {
    const parser = {
      associations: new Map([texture, sharedA, sharedB].map((item) => [item, { textures: 0 }])),
      json: { images: [{ bufferView: 3, mimeType: 'image/png' }], textures: [{ source: 0 }] },
      getDependency: async (type: string, index: number) => {
        assert.equal(type, 'bufferView');
        assert.equal(index, 3);
        return bytes.buffer;
      },
    };
    const recovery = await prepareAvatarTextures(parser as unknown as Parameters<typeof prepareAvatarTextures>[0]);
    assert.ok(recovery);
    assert.equal(sharedA.onUpdate, null);
    assert.equal(sharedB.onUpdate, null);
    assert.equal(original.width, 256);
    texture.onUpdate?.(texture);
    assert.equal(original.width, 0);
    const version = texture.version;
    await Promise.all([recovery.restore(), recovery.restore()]);
    assert.equal(decoded.length, 1);
    assert.equal(texture.image, decoded[0]);
    assert.ok(texture.version > version);
    texture.onUpdate?.(texture);
    const pending = recovery.restore();
    recovery.dispose();
    await pending;
    assert.equal(decoded.length, 2);
    assert.equal(decoded[1].width, 0);
    assert.equal(texture.onUpdate, null);
    assert.equal(shared.width, 256);
  } finally {
    if (ImageBitmap === undefined) delete globals.ImageBitmap;
    else globals.ImageBitmap = ImageBitmap;
    if (createImageBitmap === undefined) delete globals.createImageBitmap;
    else globals.createImageBitmap = createImageBitmap;
  }
});
