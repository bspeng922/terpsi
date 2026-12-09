import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createRigRetargeter, loadExternalAvatarSource } from './externalAvatar';
import { ACTION_POSES, type PoseTargets } from './presetActions';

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
