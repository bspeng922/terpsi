/**
 * SpringPhysics — Lightweight Verlet secondary-motion spring bone solver for non-VRM GLB models.
 * Automatically discovers true free-hanging hair, skirt, ribbon, cape, scarf, tail, and ear bone chains
 * (strictly skipping structural *Root hubs and fitted cloth/sleeve bones), reacts purely to inertial motion
 * around the artist's authored rest pose (zero static gravity collapse), and enforces head/torso/pelvis/leg
 * sphere colliders + outward-only skirt deflection to prevent body-through-clothing clipping.
 *
 * CALLING SPEC:
 *   createGlbSpringPhysics(options) -> { chainCount: number, update(dt: number): void, reset(): void } | undefined
 *   Side effects: Mutates discovered secondary bone local quaternions each tick.
 */
import * as THREE from 'three';

const SECONDARY_PATTERN = /(?:hair|bang|ponytail|twin|ahoge|braid|fringe|skirt|ribbon|bow|tie|cape|cloak|scarf|tail|ear|wing|tassel|feather|lace)/i;
const EXCLUDE_PATTERN = /(?:root|eye|lid|brow|lip|jaw|mouth|cheek|nose|tongue|teeth|thumb|index|middle|ring|little|pinky|finger|toe|ik|target|pole|socket|weapon|prop|push|avg|sub|twist|booba|butt|hoody|collar|callor|cloth|sleeve|cuff|dress|coat|jacket|belt|apron|hem)/i;

interface SpringJoint {
  node: THREE.Object3D;
  parent: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  boneAxis: THREE.Vector3;
  boneLength: number;
  stiffness: number;
  drag: number;
  maxAngle: number;
  isSkirt: boolean;
  currentTail: THREE.Vector3;
  prevTail: THREE.Vector3;
}

interface SphereCollider {
  node: THREE.Object3D;
  localOffset: THREE.Vector3;
  radius: number;
}

export interface SpringPhysicsSystem {
  chainCount: number;
  update: (dt: number) => void;
  reset: () => void;
}

const _headPos = new THREE.Vector3();
const _parentWorldQuat = new THREE.Quaternion();
const _restWorldQuat = new THREE.Quaternion();
const _restDir = new THREE.Vector3();
const _nextTail = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _toTail = new THREE.Vector3();
const _colliderCenter = new THREE.Vector3();
const _pushDir = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _targetWorldQuat = new THREE.Quaternion();
const _invParentQuat = new THREE.Quaternion();
const _pelvisPos = new THREE.Vector3();
const _restRadial = new THREE.Vector3();
const _curRadial = new THREE.Vector3();

function tuningFor(name: string) {
  if (/skirt/i.test(name)) {
    return { stiffness: 46, drag: 0.34, maxAngle: 0.24, isSkirt: true };
  }
  if (/cape|cloak/i.test(name)) {
    return { stiffness: 36, drag: 0.3, maxAngle: 0.34, isSkirt: false };
  }
  if (/tail|wing|ear/i.test(name)) {
    return { stiffness: 38, drag: 0.24, maxAngle: 0.42, isSkirt: false };
  }
  if (/ribbon|scarf|tie|tassel/i.test(name)) {
    return { stiffness: 28, drag: 0.26, maxAngle: 0.45, isSkirt: false };
  }
  // Hair / bangs / ponytail / twin tails
  return { stiffness: 34, drag: 0.28, maxAngle: 0.38, isSkirt: false };
}

function rawBoneName(node: THREE.Object3D): string {
  return typeof node.userData?.name === 'string' && node.userData.name ? node.userData.name : node.name;
}

export function createGlbSpringPhysics(options: {
  root: THREE.Object3D;
  skeletons: ReadonlySet<THREE.Skeleton>;
  exclude: ReadonlySet<THREE.Object3D>;
  head?: THREE.Object3D;
  chest?: THREE.Object3D;
  spine?: THREE.Object3D;
  hips?: THREE.Object3D;
  leftUpperLeg?: THREE.Object3D;
  rightUpperLeg?: THREE.Object3D;
  leftLowerLeg?: THREE.Object3D;
  rightLowerLeg?: THREE.Object3D;
  height: number;
}): SpringPhysicsSystem | undefined {
  const {
    root, skeletons, exclude,
    head, chest, spine, hips,
    leftUpperLeg, rightUpperLeg, leftLowerLeg, rightLowerLeg,
    height,
  } = options;
  root.updateMatrixWorld(true);

  const allBones = new Set<THREE.Bone>();
  for (const skeleton of skeletons) {
    for (const bone of skeleton.bones) {
      if (bone?.parent) allBones.add(bone);
    }
  }

  const secondarySet = new Set<THREE.Object3D>();
  for (const bone of allBones) {
    if (exclude.has(bone)) continue;
    const name = rawBoneName(bone);
    if (!SECONDARY_PATTERN.test(name) || EXCLUDE_PATTERN.test(name)) continue;
    // Skip multi-branch structural hub nodes (e.g. HairRoot / SkirtRoot with multiple sibling chains)
    const childBones = bone.children.filter((c) => (c as THREE.Bone).isBone);
    if (childBones.length >= 2) continue;
    secondarySet.add(bone);
  }
  if (secondarySet.size === 0) return undefined;

  const depthOf = (node: THREE.Object3D) => {
    let d = 0;
    for (let p = node.parent; p; p = p.parent) d++;
    return d;
  };
  const ordered = [...secondarySet].sort((a, b) => depthOf(a) - depthOf(b));

  const joints: SpringJoint[] = [];
  let chainRoots = 0;
  const fallbackLen = Math.max(0.04, height * 0.05);

  for (const node of ordered) {
    const parent = node.parent;
    if (!parent) continue;
    if (!secondarySet.has(parent)) chainRoots++;

    const childBone = node.children.find((c) => secondarySet.has(c) || (c as THREE.Bone).isBone);
    const localAxis = new THREE.Vector3(0, -1, 0);
    let boneLength = fallbackLen;

    if (childBone) {
      const a = node.getWorldPosition(new THREE.Vector3());
      const b = childBone.getWorldPosition(new THREE.Vector3());
      const worldDiff = b.sub(a);
      const len = worldDiff.length();
      if (len > 1e-4) {
        boneLength = Math.min(height * 0.32, len);
        const invWorld = node.getWorldQuaternion(new THREE.Quaternion()).invert();
        localAxis.copy(worldDiff.normalize().applyQuaternion(invWorld)).normalize();
      }
    } else {
      const a = parent.getWorldPosition(new THREE.Vector3());
      const b = node.getWorldPosition(new THREE.Vector3());
      const worldDiff = b.sub(a);
      const len = worldDiff.length();
      const invWorld = node.getWorldQuaternion(new THREE.Quaternion()).invert();
      if (len > 1e-4) {
        boneLength = Math.min(height * 0.14, Math.max(fallbackLen * 0.65, len * 0.7));
        localAxis.copy(worldDiff.normalize().applyQuaternion(invWorld)).normalize();
      } else {
        localAxis.set(0, -1, 0).applyQuaternion(invWorld).normalize();
      }
    }

    const headWorld = node.getWorldPosition(new THREE.Vector3());
    const worldDir = localAxis.clone().applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion())).normalize();
    const initialTail = headWorld.addScaledVector(worldDir, boneLength);
    const tune = tuningFor(rawBoneName(node));

    joints.push({
      node,
      parent,
      restLocalQuat: node.quaternion.clone(),
      boneAxis: localAxis,
      boneLength,
      ...tune,
      currentTail: initialTail.clone(),
      prevTail: initialTail.clone(),
    });
  }

  if (joints.length === 0) return undefined;

  // Build head, torso, pelvis, and leg colliders so hair & skirts push OUTWARD and never clip into the body
  const colliders: SphereCollider[] = [];
  if (head?.parent) {
    colliders.push({ node: head, localOffset: new THREE.Vector3(0, height * 0.055, 0), radius: height * 0.092 });
  }
  const torso = chest?.parent ? chest : spine?.parent ? spine : undefined;
  if (torso) {
    colliders.push({ node: torso, localOffset: new THREE.Vector3(0, height * 0.04, 0), radius: height * 0.11 });
  }
  if (hips?.parent) {
    colliders.push({ node: hips, localOffset: new THREE.Vector3(0, -height * 0.02, 0), radius: height * 0.105 });
  }
  for (const [upper, lower] of [[leftUpperLeg, leftLowerLeg], [rightUpperLeg, rightLowerLeg]] as const) {
    if (!upper?.parent) continue;
    const thighRadius = height * 0.072;
    colliders.push({ node: upper, localOffset: new THREE.Vector3(0, 0, 0), radius: thighRadius });
    if (lower?.parent) {
      const uPos = upper.getWorldPosition(new THREE.Vector3());
      const lPos = lower.getWorldPosition(new THREE.Vector3());
      const midWorld = uPos.lerp(lPos, 0.52);
      const midLocal = upper.worldToLocal(midWorld.clone());
      colliders.push({ node: upper, localOffset: midLocal, radius: height * 0.068 });
    }
  }

  function reset() {
    root.updateMatrixWorld(true);
    for (const j of joints) {
      j.node.quaternion.copy(j.restLocalQuat);
      j.node.updateMatrixWorld(true);
      j.node.getWorldPosition(_headPos);
      j.node.getWorldQuaternion(_restWorldQuat);
      _restDir.copy(j.boneAxis).applyQuaternion(_restWorldQuat).normalize();
      j.currentTail.copy(_headPos).addScaledVector(_restDir, j.boneLength);
      j.prevTail.copy(j.currentTail);
    }
  }

  function update(dt: number) {
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const stepScale = safeDt * 60;
    const damping = Math.pow(0.74, stepScale);
    root.updateMatrixWorld(true);

    const hasPelvis = Boolean(hips?.parent);
    if (hasPelvis) hips!.getWorldPosition(_pelvisPos);

    for (const j of joints) {
      j.parent.getWorldQuaternion(_parentWorldQuat);
      _restWorldQuat.copy(_parentWorldQuat).multiply(j.restLocalQuat);
      j.node.getWorldPosition(_headPos);
      _restDir.copy(j.boneAxis).applyQuaternion(_restWorldQuat).normalize();

      // Pure inertial lag around the authored rest pose (zero static gravity collapse!)
      _vel.subVectors(j.currentTail, j.prevTail).multiplyScalar((1 - j.drag) * damping);
      const maxVel = j.boneLength * 0.45;
      if (_vel.lengthSq() > maxVel * maxVel) _vel.setLength(maxVel);

      _nextTail.copy(j.currentTail).add(_vel);
      // Restoring stiffness pulls tail smoothly back toward restTail = headPos + restDir * boneLength
      const stiffnessAlpha = 1 - Math.exp(-j.stiffness * safeDt * 0.42);
      const restTailX = _headPos.x + _restDir.x * j.boneLength;
      const restTailY = _headPos.y + _restDir.y * j.boneLength;
      const restTailZ = _headPos.z + _restDir.z * j.boneLength;
      _nextTail.x += (restTailX - _nextTail.x) * stiffnessAlpha;
      _nextTail.y += (restTailY - _nextTail.y) * stiffnessAlpha;
      _nextTail.z += (restTailZ - _nextTail.z) * stiffnessAlpha;

      _toTail.subVectors(_nextTail, _headPos);
      if (_toTail.lengthSq() < 1e-8) _toTail.copy(_restDir);
      else _toTail.normalize();
      _nextTail.copy(_headPos).addScaledVector(_toTail, j.boneLength);

      // Push tail outside body colliders
      for (const col of colliders) {
        _colliderCenter.copy(col.localOffset).applyMatrix4(col.node.matrixWorld);
        _pushDir.subVectors(_nextTail, _colliderCenter);
        const distSq = _pushDir.lengthSq();
        if (distSq < col.radius * col.radius && distSq > 1e-8) {
          _pushDir.normalize();
          _nextTail.copy(_colliderCenter).addScaledVector(_pushDir, col.radius);
          _toTail.subVectors(_nextTail, _headPos).normalize();
        }
      }

      // Skirt guard: prevent skirt bones from collapsing inward closer to the pelvis centerline than their rest cone
      if (j.isSkirt && hasPelvis) {
        _restRadial.set(restTailX - _pelvisPos.x, 0, restTailZ - _pelvisPos.z);
        _curRadial.set(_nextTail.x - _pelvisPos.x, 0, _nextTail.z - _pelvisPos.z);
        const restRadLen = _restRadial.length();
        const curRadLen = _curRadial.length();
        if (restRadLen > 1e-4 && curRadLen < restRadLen) {
          if (curRadLen > 1e-4) _curRadial.multiplyScalar(restRadLen / curRadLen);
          else _curRadial.copy(_restRadial);
          _nextTail.x = _pelvisPos.x + _curRadial.x;
          _nextTail.z = _pelvisPos.z + _curRadial.z;
          _toTail.subVectors(_nextTail, _headPos).normalize();
        }
      }

      // Clamp angular deviation from rest orientation
      const dot = THREE.MathUtils.clamp(_restDir.dot(_toTail), -1, 1);
      const angle = Math.acos(dot);
      if (angle > j.maxAngle && angle > 1e-5) {
        _deltaQuat.setFromUnitVectors(_restDir, _toTail);
        _deltaQuat.slerp(_targetWorldQuat.identity(), 1 - j.maxAngle / angle);
        _toTail.copy(_restDir).applyQuaternion(_deltaQuat).normalize();
      } else {
        _deltaQuat.setFromUnitVectors(_restDir, _toTail);
      }

      j.prevTail.copy(j.currentTail);
      j.currentTail.copy(_headPos).addScaledVector(_toTail, j.boneLength);

      _targetWorldQuat.copy(_deltaQuat).multiply(_restWorldQuat);
      _invParentQuat.copy(_parentWorldQuat).invert();
      j.node.quaternion.copy(_invParentQuat).multiply(_targetWorldQuat).normalize();
      j.node.updateMatrixWorld(true);
    }
  }

  return {
    chainCount: Math.max(1, chainRoots),
    update,
    reset,
  };
}
