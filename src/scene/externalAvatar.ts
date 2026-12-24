/**
 * ExternalAvatar — Loader and full-skeleton quaternion retargeting for VRM and GLB/glTF avatars.
 *
 * CALLING SPEC:
 *   loadExternalAvatarSource(source: ExternalAvatarSource) -> Promise<HumanoidRig>
 *     source: model bytes or a bundled asset URL
 *   createRigRetargeter(root: THREE.Group, bones: RetargetBones) -> (pose: PoseTargets, speed: number, dt: number) => void
 *   Side effects: Decodes model geometry and textures through GLTFLoader and VRMLoaderPlugin.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { VRM } from '@pixiv/three-vrm';
import { translateText } from '../i18n';
import type { HumanoidRig, RigMetrics } from './avatarTypes';
import type { PoseTargets } from './presetActions';
import { createGlbFacePose } from './avatarFace';
import { prepareAvatarTextures } from './avatarTextures';
import { createEmbeddedAnimationController } from './embeddedMotion';
import { createFootIkSolver } from './footIk';
import { createHandPoseRig } from './handPoses';
import { createGlbJointCorrectives } from './jointCorrectives';
import { createMotionRig } from './motionRig';
import { createNativeMotionRig } from './nativeMotion';
import { createGlbSpringPhysics } from './springPhysics';

export type ExternalAvatarSource =
  | { name: string; bytes: Uint8Array | ArrayBuffer; quarterTurns?: number }
  | { name: string; url: string; releaseUploadedImages?: boolean };
export type AvatarMotionSupport = 'full' | 'partial' | 'static';
export type PreparedAvatar = HumanoidRig & {
  motionSupport: AvatarMotionSupport;
  restoreTextures?: () => Promise<void>;
  setQuarterTurns: (quarterTurns: number) => void;
};

export class AvatarPreparationError extends Error {}

export interface RetargetBones {
  hips: THREE.Object3D;
  spine: THREE.Object3D;
  head: THREE.Object3D;
  leftUpperArm: THREE.Object3D;
  leftLowerArm: THREE.Object3D;
  rightUpperArm: THREE.Object3D;
  rightLowerArm: THREE.Object3D;
  leftUpperLeg: THREE.Object3D;
  leftLowerLeg: THREE.Object3D;
  rightUpperLeg: THREE.Object3D;
  rightLowerLeg: THREE.Object3D;
  chest?: THREE.Object3D;
  upperChest?: THREE.Object3D;
  neck?: THREE.Object3D;
  leftShoulder?: THREE.Object3D;
  rightShoulder?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftFoot?: THREE.Object3D;
  rightFoot?: THREE.Object3D;
  leftToes?: THREE.Object3D;
  rightToes?: THREE.Object3D;
  leftLegSub?: THREE.Object3D;
  rightLegSub?: THREE.Object3D;
}

export const BONE_ALIASES: Record<keyof RetargetBones, readonly string[]> = {
  hips: ['hips', 'pelvis', 'hip', 'lowerback', 'センター', 'グルーブ', '下半身', '腰'],
  spine: ['spine', 'spine01', 'spine1', 'torso', 'abdomen', 'waist', 'chest', 'spine2', '上半身'],
  chest: ['chest', 'spine02', 'spine1', 'spine2', 'thorax', 'upperback', 'upperchest', '上半身2'],
  upperChest: ['upperchest', 'spine03', 'spine3', 'spine2', 'chest2', 'chest1', '上半身3'],
  head: ['head', '頭'],
  leftShoulder: ['leftshoulder', 'lshoulder', 'shoulderl', 'leftclavicle', 'lclavicle', 'claviclel', 'leftcollar', 'lcollar', 'collarl', '左肩'],
  rightShoulder: ['rightshoulder', 'rshoulder', 'shoulderr', 'rightclavicle', 'rclavicle', 'clavicler', 'rightcollar', 'rcollar', 'collarr', '右肩'],
  leftUpperArm: ['leftupperarm', 'lupperarm', 'leftarm', 'arml', 'upperarml', 'lshldr', 'shldrl', 'leftshldr', '左腕'],
  rightUpperArm: ['rightupperarm', 'rupperarm', 'rightarm', 'armr', 'upperarmr', 'rshldr', 'shldrr', 'rightshldr', '右腕'],
  leftLowerArm: ['leftlowerarm', 'lforearm', 'leftforearm', 'forearml', 'lowerarml', 'elbowl', '左ひじ', '左肘'],
  rightLowerArm: ['rightlowerarm', 'rforearm', 'rightforearm', 'forearmr', 'lowerarmr', 'elbowr', '右ひじ', '右肘'],
  leftUpperLeg: ['leftupperleg', 'upperlegl', 'lupperleg', 'lthigh', 'leftupleg', 'thighl', 'leftthigh', 'legl', 'lhipjoint', '左足', '左足d'],
  rightUpperLeg: ['rightupperleg', 'upperlegr', 'rupperleg', 'rthigh', 'rightupleg', 'thighr', 'rightthigh', 'legr', 'rhipjoint', '右足', '右足d'],
  leftLowerLeg: ['leftlowerleg', 'lowerlegl', 'llowerleg', 'lcalf', 'leftleg', 'shinl', 'calfl', 'leftcalf', 'kneel', 'lshin', '左ひざ', '左膝'],
  rightLowerLeg: ['rightlowerleg', 'lowerlegr', 'rlowerleg', 'rcalf', 'rightleg', 'shinr', 'calfr', 'rightcalf', 'kneer', 'rshin', '右ひざ', '右膝'],
  neck: ['neck', 'neck01', 'neck1', '首'],
  leftHand: ['lefthand', 'lhand', 'handl', 'wristl', '左手首', '左手'],
  rightHand: ['righthand', 'rhand', 'handr', 'wristr', '右手首', '右手'],
  leftFoot: ['leftfoot', 'lfoot', 'footl', 'anklel', '左足首'],
  rightFoot: ['rightfoot', 'rfoot', 'footr', 'ankler', '右足首'],
  leftToes: ['lefttoes', 'lefttoebase', 'ltoes', 'toel', 'toesl', 'lefttoe', 'ltoe0', 'ltoe', 'balll', 'lball', 'leftball', '左つま先'],
  rightToes: ['righttoes', 'righttoebase', 'rtoes', 'toer', 'toesr', 'righttoe', 'rtoe0', 'rtoe', 'ballr', 'rball', 'rightball', '右つま先'],
  leftLegSub: ['leftlegsub', 'llegsub', 'legsubl'],
  rightLegSub: ['rightlegsub', 'rlegsub', 'legsubr'],
};

function normalizeFullWidthDigits(text: string): string {
  return text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

export function boneNameParts(name: string): string[] {
  return normalizeFullWidthDigits(name).toLowerCase()
    .replace(/(?:[_.-]\d+)+$/, '')
    .replace(/^(?:bip\d+|mixamorig\d*)/, '')
    .match(/[a-z0-9]+|[\u3040-\u30ff\u4e00-\u9fff]+[0-9]*/g) ?? [];
}

function isDescendantOf(node: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent === ancestor) return true;
  }
  return false;
}

function indexBoneAliases(skeletons: ReadonlySet<THREE.Skeleton>) {
  const exact = new Map<string, THREE.Bone[]>();
  const suffix = new Map<string, THREE.Bone[]>();
  const raw = new Map<string, THREE.Bone[]>();
  const seen = new Set<THREE.Bone>();
  const pushKey = (map: Map<string, THREE.Bone[]>, key: string, bone: THREE.Bone) => {
    const matches = map.get(key);
    if (matches) matches.push(bone);
    else map.set(key, [bone]);
  };
  for (const skeleton of skeletons) {
    for (const bone of skeleton.bones) {
      if (!bone?.parent || seen.has(bone)) continue;
      seen.add(bone);
      // Use the authored name before GLTFLoader removes namespace separators and appends unique IDs.
      const authored = typeof bone.userData.name === 'string' ? bone.userData.name : bone.name;
      const parts = boneNameParts(authored);
      for (let i = parts.length - 1, key = ''; i >= 0; i--) {
        key = parts[i] + key;
        pushKey(i === 0 ? exact : suffix, key, bone);
      }
      // Preserve numbered chain suffixes (e.g. UE4/UE5 spine_01/spine_02/spine_03, neck_01) as a fallback index
      const rawParts = normalizeFullWidthDigits(authored).toLowerCase()
        .replace(/^(?:bip\d+|mixamorig\d*)/, '')
        .match(/[a-z0-9]+|[\u3040-\u30ff\u4e00-\u9fff]+[0-9]*/g) ?? [];
      for (let i = rawParts.length - 1, key = ''; i >= 0; i--) {
        key = rawParts[i] + key;
        pushKey(raw, key, bone);
      }
    }
  }
  return { exact, suffix, raw };
}

interface RetargetBinding {
  node: THREE.Object3D;
  leftInv: THREE.Quaternion;
  rightBase: THREE.Quaternion;
}

const REST_ARM_CLEARANCE = 0.24;
const _downAxis = new THREE.Vector3(0, -1, 0);
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _qProc = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();

function computeLimbDownOffset(upper: THREE.Object3D, child: THREE.Object3D): THREE.Quaternion {
  if (!upper.parent || !child.parent) return new THREE.Quaternion();
  upper.getWorldPosition(_pA);
  child.getWorldPosition(_pB);
  _dir.subVectors(_pB, _pA);
  if (_dir.lengthSq() < 1e-6) return new THREE.Quaternion();
  _dir.normalize();
  if (_dir.y > 0.999) {
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
  }
  return new THREE.Quaternion().setFromUnitVectors(_dir, _downAxis);
}

function makeBinding(
  node: THREE.Object3D,
  preOffset: THREE.Quaternion,
  postOffset: THREE.Quaternion,
): RetargetBinding | null {
  if (!node.parent) return null;
  const parentWorld = node.parent.getWorldQuaternion(new THREE.Quaternion());
  const restLocal = node.quaternion.clone();

  // Upper limbs use preOffset = I, postOffset = downOffset so the bone moves from T/A-pose to -Y.
  // Lower limbs use preOffset = downOffset, postOffset = downOffset since their parent already rotated.
  const preWorld = preOffset.clone().multiply(parentWorld);
  const rightBase = postOffset.clone().multiply(parentWorld).multiply(restLocal);

  return {
    node,
    leftInv: preWorld.invert(),
    rightBase,
  };
}

function applyBinding(
  binding: RetargetBinding | null,
  rx: number,
  ry: number,
  rz: number,
  alpha: number,
): void {
  if (!binding) return;
  _euler.set(rx, ry, rz, 'XYZ');
  _qProc.setFromEuler(_euler);
  _qTarget.copy(binding.leftInv).multiply(_qProc).multiply(binding.rightBase);
  binding.node.quaternion.slerp(_qTarget, alpha);
}

function relaxedUpperArm(upper: THREE.Object3D, lower: THREE.Object3D, spread: number): THREE.Quaternion | undefined {
  if (!lower.parent) return undefined;
  const down = computeLimbDownOffset(upper, lower);
  const binding = makeBinding(upper, new THREE.Quaternion(), down);
  if (!binding) return undefined;
  const outward = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, spread));
  return binding.leftInv.multiply(outward).multiply(binding.rightBase).normalize();
}

function createLegClothingFollower(bones: RetargetBones) {
  const bindings = [
    [bones.leftUpperLeg, bones.leftLegSub],
    [bones.rightUpperLeg, bones.rightLegSub],
  ].flatMap(([thigh, helper]) => {
    if (!thigh?.parent || !helper || thigh.parent !== helper.parent) return [];
    const name = typeof helper.userData.name === 'string' ? helper.userData.name : helper.name;
    return [{ thigh, helper, name, thighRestInverse: thigh.quaternion.clone().invert(), helperRest: helper.quaternion.clone() }];
  });
  if (bindings.length === 0) return undefined;

  return (authoredTracks?: ReadonlyMap<string, unknown>) => {
    for (const binding of bindings) {
      if (authoredTracks?.has(binding.name)) continue;
      // The thigh and the pants helper share a parent, but can have different bind axes.
      binding.helper.quaternion.copy(binding.thigh.quaternion)
        .multiply(binding.thighRestInverse).multiply(binding.helperRest).normalize();
    }
  };
}

/**
 * Captures each bone's rest orientation in facing-+Z character root space and
 * returns a frame updater that retargets procedural PoseTargets cleanly onto
 * VRM 0.0, VRM 1.0, T-pose, A-pose, or arbitrary glTF humanoid skeletons.
 */
export function createRigRetargeter(
  root: THREE.Group,
  bones: RetargetBones,
  syncLegClothing = createLegClothingFollower(bones),
): (pose: PoseTargets, speed: number, dt: number) => void {
  root.updateMatrixWorld(true);

  const identity = new THREE.Quaternion();
  const leftArmDown = computeLimbDownOffset(bones.leftUpperArm, bones.leftLowerArm.parent ? bones.leftLowerArm : bones.leftHand ?? bones.leftLowerArm);
  const rightArmDown = computeLimbDownOffset(bones.rightUpperArm, bones.rightLowerArm.parent ? bones.rightLowerArm : bones.rightHand ?? bones.rightLowerArm);

  const hipsBind = makeBinding(bones.hips, identity, identity);
  const spineBind = makeBinding(bones.spine, identity, identity);
  const chestBind = bones.chest && bones.chest !== bones.spine ? makeBinding(bones.chest, identity, identity) : null;
  const upperChestBind = bones.upperChest && bones.upperChest !== bones.chest && bones.upperChest !== bones.spine
    ? makeBinding(bones.upperChest, identity, identity)
    : null;
  const headBind = makeBinding(bones.head, identity, identity);
  const leftShoulderBind = bones.leftShoulder ? makeBinding(bones.leftShoulder, identity, identity) : null;
  const rightShoulderBind = bones.rightShoulder ? makeBinding(bones.rightShoulder, identity, identity) : null;
  const leftUpperArmBind = makeBinding(bones.leftUpperArm, identity, leftArmDown);
  const leftLowerArmBind = makeBinding(bones.leftLowerArm, leftArmDown, leftArmDown);
  const rightUpperArmBind = makeBinding(bones.rightUpperArm, identity, rightArmDown);
  const rightLowerArmBind = makeBinding(bones.rightLowerArm, rightArmDown, rightArmDown);
  const leftUpperLegBind = makeBinding(bones.leftUpperLeg, identity, identity);
  const leftLowerLegBind = makeBinding(bones.leftLowerLeg, identity, identity);
  const rightUpperLegBind = makeBinding(bones.rightUpperLeg, identity, identity);
  const rightLowerLegBind = makeBinding(bones.rightLowerLeg, identity, identity);
  const neckBind = bones.neck ? makeBinding(bones.neck, identity, identity) : null;
  const leftHandBind = bones.leftHand ? makeBinding(bones.leftHand, leftArmDown, leftArmDown) : null;
  const rightHandBind = bones.rightHand ? makeBinding(bones.rightHand, rightArmDown, rightArmDown) : null;
  const leftFootBind = bones.leftFoot ? makeBinding(bones.leftFoot, identity, identity) : null;
  const rightFootBind = bones.rightFoot ? makeBinding(bones.rightFoot, identity, identity) : null;
  const leftLegSubBind = bones.leftLegSub && bones.leftLegSub.parent !== bones.leftUpperLeg.parent
    ? makeBinding(bones.leftLegSub, identity, identity) : null;
  const rightLegSubBind = bones.rightLegSub && bones.rightLegSub.parent !== bones.rightUpperLeg.parent
    ? makeBinding(bones.rightLegSub, identity, identity) : null;

  return (pose: PoseTargets, speed: number, dt: number) => {
    const safeDt = Math.max(0, Math.min(dt, 0.1));
    const alpha = 1 - Math.exp(-speed * safeDt);

    root.position.y = THREE.MathUtils.damp(root.position.y, Math.max(-0.24, pose.hipsYOffset), speed, safeDt);
    root.position.x = THREE.MathUtils.damp(root.position.x, pose.hipsX * 0.65, speed, safeDt);

    // Body-through-clothing clearance guards (zero allocations):
    // 1) Keep hanging arms clear of puffy jackets/hoodies when resting at the sides
    const leftSideWeight = THREE.MathUtils.clamp(1 - Math.max(0, -pose.leftArmX - 0.28) / 0.6, 0, 1);
    const rightSideWeight = THREE.MathUtils.clamp(1 - Math.max(0, -pose.rightArmX - 0.28) / 0.6, 0, 1);
    const leftArmZ = Math.max(pose.leftArmZ, REST_ARM_CLEARANCE * leftSideWeight);
    const rightArmZ = Math.min(pose.rightArmZ, -REST_ARM_CLEARANCE * rightSideWeight);

    // 2) Keep thighs separated from crossing inward and splay slightly when raised high to clear skirts/shorts
    const leftLiftSpread = THREE.MathUtils.clamp((-pose.leftLegX - 0.38) * 0.13, 0, 0.12);
    const rightLiftSpread = THREE.MathUtils.clamp((-pose.rightLegX - 0.38) * 0.13, 0, 0.12);
    const leftLegZ = Math.max(pose.leftLegZ, 0.025 + leftLiftSpread);
    const rightLegZ = Math.min(pose.rightLegZ, -0.025 - rightLiftSpread);

    applyBinding(hipsBind, 0, pose.hipsRotY, pose.hipsRotZ, alpha);
    // Distribute spine bend naturally across spine -> chest -> upperChest when available
    const spineShare = chestBind ? (upperChestBind ? 0.52 : 0.62) : 1;
    const chestShare = chestBind ? (upperChestBind ? 0.32 : 0.38) : 0;
    const upperShare = upperChestBind ? 0.16 : 0;
    applyBinding(spineBind, pose.spineRotX * spineShare, pose.spineRotY * spineShare, pose.spineRotZ * spineShare, alpha);
    if (chestBind) {
      applyBinding(
        chestBind,
        pose.spineRotX * chestShare + (pose.chestRotX ?? 0),
        pose.spineRotY * chestShare + (pose.chestRotY ?? 0),
        pose.spineRotZ * chestShare + (pose.chestRotZ ?? 0),
        alpha,
      );
    }
    if (upperChestBind) {
      applyBinding(
        upperChestBind,
        pose.spineRotX * upperShare + (pose.chestRotX ?? 0) * 0.45,
        pose.spineRotY * upperShare + (pose.chestRotY ?? 0) * 0.45,
        pose.spineRotZ * upperShare + (pose.chestRotZ ?? 0) * 0.45,
        alpha,
      );
    }

    const headPitch = THREE.MathUtils.clamp(pose.headRotX, -0.45, 0.34);
    const neckPitch = neckBind ? headPitch * 0.32 : 0;
    const neckYaw = neckBind ? pose.headRotY * 0.28 : 0;
    applyBinding(neckBind, neckPitch, neckYaw, pose.headRotZ * 0.25, alpha);
    applyBinding(headBind, headPitch - neckPitch, pose.headRotY - neckYaw, pose.headRotZ * (neckBind ? 0.75 : 1), alpha);

    // Clavicle elevation when raising arms overhead (prevents upper arms cutting into jacket/hoodie shoulder seams)
    const autoLeftShrug = Math.max(0, Math.abs(leftArmZ) - 1.05) * 0.16;
    const autoRightShrug = Math.max(0, Math.abs(rightArmZ) - 1.05) * 0.16;
    const leftClav = THREE.MathUtils.clamp((pose.leftShoulderZ ?? 0) * 0.5 + autoLeftShrug, -0.24, 0.24);
    const rightClav = THREE.MathUtils.clamp((pose.rightShoulderZ ?? 0) * 0.5 - autoRightShrug, -0.24, 0.24);
    applyBinding(leftShoulderBind, 0, 0, -leftClav, alpha);
    applyBinding(rightShoulderBind, 0, 0, -rightClav, alpha);

    applyBinding(leftUpperArmBind, pose.leftArmX, pose.leftArmY ?? 0, -leftArmZ, alpha);
    applyBinding(leftLowerArmBind, pose.leftForearmX, pose.leftForearmY ?? 0, 0, alpha);
    applyBinding(rightUpperArmBind, pose.rightArmX, pose.rightArmY ?? 0, -rightArmZ, alpha);
    applyBinding(rightLowerArmBind, pose.rightForearmX, pose.rightForearmY ?? 0, 0, alpha);
    applyBinding(leftHandBind, 0, 0, pose.leftWristZ ?? 0, alpha);
    applyBinding(rightHandBind, 0, 0, pose.rightWristZ ?? 0, alpha);

    applyBinding(leftUpperLegBind, pose.leftLegX, 0, -leftLegZ, alpha);
    applyBinding(leftLowerLegBind, pose.leftKneeX, 0, 0, alpha);
    applyBinding(rightUpperLegBind, pose.rightLegX, 0, -rightLegZ, alpha);
    applyBinding(rightLowerLegBind, pose.rightKneeX, 0, 0, alpha);
    applyBinding(leftLegSubBind, pose.leftLegX * 0.78, 0, -leftLegZ * 0.78, alpha);
    applyBinding(rightLegSubBind, pose.rightLegX * 0.78, 0, -rightLegZ * 0.78, alpha);
    applyBinding(leftFootBind, pose.leftAnkleX ?? -(pose.leftLegX + pose.leftKneeX) * 0.5, 0, 0, alpha);
    applyBinding(rightFootBind, pose.rightAnkleX ?? -(pose.rightLegX + pose.rightKneeX) * 0.5, 0, 0, alpha);
    syncLegClothing?.();
  };
}

function modelBuffer(bytes: Uint8Array | ArrayBuffer): ArrayBuffer {
  const view = ArrayBuffer.isView(bytes) ? bytes : new Uint8Array(bytes);
  const { buffer } = view;
  if (buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === buffer.byteLength) return buffer;
  // GLTFLoader expects a whole ArrayBuffer from this window.
  return new Uint8Array(view).buffer;
}

function isOnScreenRight(left?: THREE.Object3D, right?: THREE.Object3D): boolean {
  return Boolean(left && right && left.getWorldPosition(_pA).x > right.getWorldPosition(_pB).x);
}

// Pure bone branches contribute matrices to skinning but contain no drawables.
// Three updates their world matrices even when render-list traversal skips them.
function skipBoneDrawTraversal(skeletons: ReadonlySet<THREE.Skeleton>) {
  for (const skeleton of skeletons) {
    for (const bone of skeleton.bones) {
      if (!bone || bone.parent instanceof THREE.Bone) continue;
      let bonesOnly = true;
      bone.traverse((node) => { if (!(node instanceof THREE.Bone)) bonesOnly = false; });
      if (bonesOnly) bone.visible = false;
    }
  }
}

function normalizeModelScene(modelScene: THREE.Group, hideDisplayBase: boolean) {
  const skeletons = new Set<THREE.Skeleton>();
  const skinBounds = new THREE.Box3();
  const otherMeshes: { mesh: THREE.Mesh; bounds: THREE.Box3 }[] = [];
  modelScene.updateMatrixWorld(true);
  modelScene.traverseVisible((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const skinned = mesh instanceof THREE.SkinnedMesh;
    const geometryBounds = skinned || mesh instanceof THREE.InstancedMesh ? mesh : mesh.geometry;
    if (!geometryBounds.boundingBox) geometryBounds.computeBoundingBox();
    if (!geometryBounds.boundingBox || geometryBounds.boundingBox.isEmpty()) return;
    const bounds = geometryBounds.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    if (!Number.isFinite(bounds.min.lengthSq() + bounds.max.lengthSq())) {
      throw new AvatarPreparationError(translateText('The model mesh bounds are invalid.'));
    }
    if (skinned) {
      skeletons.add(mesh.skeleton);
      skinBounds.union(bounds);
      // Rest bounds do not contain all the poses used by the dance engine.
      mesh.frustumCulled = false;
    } else {
      otherMeshes.push({ mesh, bounds });
    }
    // Avoid Three.js two-pass BackSide/FrontSide `needsUpdate = true` churn per frame on transparent double-sided parts
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (mat && mat.transparent && mat.side === THREE.DoubleSide) {
        mat.forceSinglePass = true;
      }
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });

  const modelBounds = skinBounds.clone();
  const skinHeight = skinBounds.isEmpty() ? 0 : skinBounds.max.y - skinBounds.min.y;
  for (const { mesh, bounds } of otherMeshes) {
    const { min, max } = bounds;
    // Some exports include a large static floor under a skinned character.
    const isDisplayBase = hideDisplayBase && skinHeight > 0
      && Math.abs(min.y - skinBounds.min.y) < skinHeight * 0.05 && max.y - min.y < skinHeight * 0.01
      && max.x - min.x > skinHeight * 1.35 && max.z - min.z > skinHeight * 1.35
      && min.x <= skinBounds.min.x && max.x >= skinBounds.max.x
      && min.z <= skinBounds.min.z && max.z >= skinBounds.max.z;
    if (isDisplayBase) mesh.visible = false;
    else modelBounds.union(bounds);
  }
  if (modelBounds.isEmpty()) throw new AvatarPreparationError(translateText('The model has no visible meshes.'));
  const size = modelBounds.getSize(new THREE.Vector3());
  const heightSpan = size.y > 0 ? size.y : Math.max(size.x, size.z, 1);
  const scale = THREE.MathUtils.clamp(1.62 / heightSpan, 0.001, 100);
  const origin = modelBounds.getCenter(new THREE.Vector3());
  origin.y = modelBounds.min.y;
  modelScene.scale.multiplyScalar(scale);
  modelScene.position.sub(origin).multiplyScalar(scale);
  return { skeletons, height: heightSpan * scale };
}

function disposeModel(scenes: readonly THREE.Group[], vrm?: VRM): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const bitmaps = new Set<ImageBitmap>();
  const skeletons = new Set<THREE.Skeleton>();
  for (const scene of scenes) {
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
        if (object.geometry) geometries.add(object.geometry);
        if (object instanceof THREE.SkinnedMesh && object.skeleton) skeletons.add(object.skeleton);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (material) materials.add(material);
        }
      }
    });
  }
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) textures.add(value);
    }
    const uniforms = (material as THREE.ShaderMaterial).uniforms;
    if (uniforms && typeof uniforms === 'object') {
      for (const uniform of Object.values(uniforms)) {
        if (uniform?.value instanceof THREE.Texture) textures.add(uniform.value);
      }
    }
    material.dispose();
  }
  for (const texture of textures) {
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) bitmaps.add(texture.image);
    texture.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const skeleton of skeletons) skeleton.dispose();
  for (const bitmap of bitmaps) bitmap.close();
  if (vrm?.scene) vrm.scene.clear();
}

function prepareOrientation(
  root: THREE.Group,
  modelScene: THREE.Group,
  skeletons: ReadonlySet<THREE.Skeleton>,
  boneIndexes: ReturnType<typeof indexBoneAliases>,
  height: number,
  vrm?: VRM,
) {
  const dummy = () => new THREE.Object3D();
  const findBone = (name: keyof RetargetBones, ancestor?: THREE.Object3D): THREE.Object3D | undefined => {
    if (vrm) {
      if (name === 'leftLegSub' || name === 'rightLegSub') return undefined;
      return vrm.humanoid.getNormalizedBoneNode(name) ?? undefined;
    }
    for (const index of [boneIndexes.exact, boneIndexes.suffix, boneIndexes.raw]) {
      for (const alias of BONE_ALIASES[name]) {
        const joint = index.get(alias)?.find((bone) => !ancestor || isDescendantOf(bone, ancestor));
        if (joint) return joint;
      }
    }
  };

  const leftArm = findBone('leftUpperArm');
  const rightArm = findBone('rightUpperArm');
  const leftForearm = findBone('leftLowerArm', leftArm);
  const rightForearm = findBone('rightLowerArm', rightArm);
  const leftLeg = findBone('leftUpperLeg');
  const rightLeg = findBone('rightUpperLeg');
  const leftKnee = findBone('leftLowerLeg', leftLeg);
  const rightKnee = findBone('rightLowerLeg', rightLeg);
  const swapArms = isOnScreenRight(leftArm, rightArm);
  const swapLegs = isOnScreenRight(leftLeg, rightLeg);
  const spine = findBone('spine');
  const chest = spine && findBone('chest', spine);
  const hips = findBone('hips') ?? boneIndexes.exact.get('root')?.find((bone) => (
    spine && leftLeg && rightLeg && [spine, leftLeg, rightLeg].every((joint) => isDescendantOf(joint, bone))
  ));
  const head = findBone('head');
  const coreBones = {
    hips: hips ?? dummy(),
    spine: spine ?? dummy(),
    head: head ?? dummy(),
    leftUpperArm: (swapArms ? rightArm : leftArm) ?? dummy(),
    rightUpperArm: (swapArms ? leftArm : rightArm) ?? dummy(),
    leftLowerArm: (swapArms ? rightForearm : leftForearm) ?? dummy(),
    rightLowerArm: (swapArms ? leftForearm : rightForearm) ?? dummy(),
    leftUpperLeg: (swapLegs ? rightLeg : leftLeg) ?? dummy(),
    rightUpperLeg: (swapLegs ? leftLeg : rightLeg) ?? dummy(),
    leftLowerLeg: (swapLegs ? rightKnee : leftKnee) ?? dummy(),
    rightLowerLeg: (swapLegs ? leftKnee : rightKnee) ?? dummy(),
  };
  const core = Object.values(coreBones);
  const joints = core.filter((bone) => bone.parent).length;
  const leftFoot = findBone(swapLegs ? 'rightFoot' : 'leftFoot', swapLegs ? rightKnee ?? rightLeg : leftKnee ?? leftLeg);
  const rightFoot = findBone(swapLegs ? 'leftFoot' : 'rightFoot', swapLegs ? leftKnee ?? leftLeg : rightKnee ?? rightLeg);
  const bones: RetargetBones = {
    ...coreBones,
    chest,
    upperChest: chest && findBone('upperChest', chest),
    neck: findBone('neck'),
    leftShoulder: findBone(swapArms ? 'rightShoulder' : 'leftShoulder'),
    rightShoulder: findBone(swapArms ? 'leftShoulder' : 'rightShoulder'),
    leftHand: findBone(swapArms ? 'rightHand' : 'leftHand', swapArms ? rightForearm ?? rightArm : leftForearm ?? leftArm),
    rightHand: findBone(swapArms ? 'leftHand' : 'rightHand', swapArms ? leftForearm ?? leftArm : rightForearm ?? rightArm),
    leftFoot,
    rightFoot,
    leftToes: leftFoot && findBone(swapLegs ? 'rightToes' : 'leftToes', leftFoot),
    rightToes: rightFoot && findBone(swapLegs ? 'leftToes' : 'rightToes', rightFoot),
    leftLegSub: findBone(swapLegs ? 'rightLegSub' : 'leftLegSub', hips),
    rightLegSub: findBone(swapLegs ? 'leftLegSub' : 'rightLegSub', hips),
  };

  const proportions = height / 1.62;
  const headWorldY = head?.getWorldPosition(_pA).y ?? height * 0.89;
  const metrics: RigMetrics = {
    totalHeight: height,
    headCenterY: THREE.MathUtils.clamp(headWorldY, height * 0.55, height * 0.96),
    headRadius: 0.15 * proportions,
    bodyCenterY: 0.66 * proportions,
    bodyRadius: 0.25 * proportions,
    shadowRadius: 0.58 * proportions,
  };
  root.updateMatrixWorld(true);
  const applyFacePose = vrm
    ? undefined
    : createGlbFacePose(new Map([...boneIndexes.exact].map(([key, matches]) => [key, matches[0]])), modelScene);
  const handRig = createHandPoseRig({
    vrm,
    skeletons,
    leftHand: bones.leftHand,
    rightHand: bones.rightHand,
    swapArms,
  });
  const mappedSet = new Set<THREE.Object3D>(
    Object.values(bones).filter((node): node is THREE.Object3D => Boolean(node?.parent)),
  );
  const springPhysics = vrm
    ? undefined
    : createGlbSpringPhysics({
      root,
      skeletons,
      exclude: mappedSet,
      head: bones.head,
      chest: bones.chest,
      upperChest: bones.upperChest,
      spine: bones.spine,
      hips: bones.hips,
      leftHand: bones.leftHand,
      rightHand: bones.rightHand,
      leftUpperArm: bones.leftUpperArm,
      rightUpperArm: bones.rightUpperArm,
      leftLowerArm: bones.leftLowerArm,
      rightLowerArm: bones.rightLowerArm,
      leftUpperLeg: bones.leftUpperLeg,
      rightUpperLeg: bones.rightUpperLeg,
      leftLowerLeg: bones.leftLowerLeg,
      rightLowerLeg: bones.rightLowerLeg,
      height,
    });
  const footIk = createFootIkSolver(root, bones);
  const nativeMotionRig = vrm ? undefined : createNativeMotionRig(skeletons, mappedSet);
  const syncLegClothing = createLegClothingFollower(bones);
  const motionSupport: AvatarMotionSupport = joints === core.length ? 'full' : joints > 0 ? 'partial' : 'static';
  return {
    ...bones,
    baseHipsY: bones.hips.position.y,
    metrics,
    motionSupport,
    applyRetargetedPose: createRigRetargeter(root, bones, syncLegClothing),
    syncLegClothing,
    applyJointCorrectives: vrm ? undefined : createGlbJointCorrectives(bones),
    motionRig: createMotionRig(root, bones, height, {
      leftUpperArm: relaxedUpperArm(bones.leftUpperArm, bones.leftLowerArm, -REST_ARM_CLEARANCE),
      rightUpperArm: relaxedUpperArm(bones.rightUpperArm, bones.rightLowerArm, REST_ARM_CLEARANCE),
    }),
    nativeMotionRig,
    handRig,
    springPhysics,
    footIk,
    applyFacePose,
  };
}

export async function loadExternalAvatarSource(source: ExternalAvatarSource, loadVrm = true): Promise<PreparedAvatar> {
  const imported = 'bytes' in source;
  const loader = new GLTFLoader();
  loader.register((parser) => ({
    name: 'TerpsiAvatar',
    beforeRoot: async () => {
      const json: { buffers?: { uri?: unknown }[]; images?: { uri?: unknown }[]; animations?: unknown[] } = parser.json;
      const assets = [...(json.buffers ?? []), ...(json.images ?? [])];
      if (assets.some(({ uri }) => uri !== undefined && (typeof uri !== 'string' || !/^data:/i.test(uri)))) {
        throw new AvatarPreparationError(translateText('The model references external textures or buffers. Please export a self-contained GLB, VRM, or glTF file.'));
      }
      // Bundled avatars use optimized .tmot clips; user-imported GLBs retain embedded animations for native playback.
      if (!imported) delete json.animations;
    },
  }));
  const vrmSupport = loadVrm ? await import('@pixiv/three-vrm') : undefined;
  if (vrmSupport) loader.register((parser) => new vrmSupport.VRMLoaderPlugin(parser));
  // The mounted rig needs the scenes for disposal, not the GLTF result. That
  // result also retains the parser's binary GLB and temporary buffer views.
  const { scene, scenes, userData, animations, parser } = 'url' in source
    ? await loader.loadAsync(source.url)
    : await loader.parseAsync(modelBuffer(source.bytes), '');
  const vrm = userData?.vrm as VRM | undefined;

  try {
    const modelScene = vrm ? vrm.scene : scene;
    if (!modelScene) throw new AvatarPreparationError(translateText('The model has no visible scene.'));
    if (vrm) vrmSupport?.VRMUtils.rotateVRM0(vrm);
    const { skeletons, height } = normalizeModelScene(modelScene, imported && !vrm);
    if (!imported && !vrm) skipBoneDrawTraversal(skeletons);
    const boneIndexes = indexBoneAliases(skeletons);

    const root = new THREE.Group();
    root.name = `avatar_custom_${source.name}`;
    const facing = new THREE.Group();
    facing.add(modelScene);
    root.add(facing);

    // Capture each direction's joint & face bindings at that exact facing angle.
    const orientations = Array.from({ length: imported ? 4 : 1 }, (_, turns) => {
      facing.rotation.y = -turns * Math.PI / 2;
      return prepareOrientation(root, modelScene, skeletons, boneIndexes, height, vrm);
    });
    const embeddedMotion = imported && !vrm && animations?.length
      ? createEmbeddedAnimationController(modelScene, animations, skeletons)
      : undefined;
    const textures = !imported && source.releaseUploadedImages ? await prepareAvatarTextures(parser) : undefined;
    const avatar: PreparedAvatar = {
      kind: vrm ? 'vrm' : 'glb',
      id: 'custom',
      root,
      ...orientations[0],
      embeddedMotion,
      restoreTextures: textures?.restore,
      skirtPanels: [],
      glowMaterials: [],
      face: {},
      vrm,
      isChibi: false,
      setQuarterTurns(turns) {
        const orientation = orientations[turns];
        if (!orientation) throw new AvatarPreparationError(translateText('Invalid model orientation.'));
        avatar.motionRig?.apply(null, 0);
        avatar.nativeMotionRig?.reset();
        avatar.embeddedMotion?.reset();
        facing.rotation.y = -turns * Math.PI / 2;
        Object.assign(avatar, orientation);
        avatar.springPhysics?.reset();
      },
      dispose: () => {
        textures?.dispose();
        embeddedMotion?.dispose();
        disposeModel(scenes, vrm);
      },
    };
    avatar.setQuarterTurns(imported ? source.quarterTurns ?? 0 : 0);
    return avatar;
  } catch (error) {
    disposeModel(scenes, vrm);
    throw error;
  }
}
