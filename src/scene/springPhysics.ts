/**
 * SpringPhysics — Lightweight Verlet secondary-motion spring bone solver for non-VRM GLB models.
 * Automatically discovers true free-hanging hair, skirt, ribbon, cape, scarf, tail, and ear bone chains
 * (strictly skipping structural *Root hubs and fitted cloth/sleeve bones), reacts purely to inertial motion
 * around the artist's authored rest pose (zero static gravity collapse), and enforces head/torso/pelvis/leg
 * sphere colliders and skirt deflection driven by the final thigh pose.
 *
 * CALLING SPEC:
 *   createGlbSpringPhysics(options) -> { chainCount: number, update(dt: number): void, reset(): void } | undefined
 *   Side effects: Mutates discovered secondary bone local quaternions each tick.
 */
import * as THREE from 'three';
import { collectChainAncestors, updateOrderedMatrices } from './boneChainUtils';

const SKIRT_PATTERN = /skirt|(?:^|[_.-])qun[a-z]?(?=[_.\d-]|$)/i;
const SECONDARY_PATTERN = /(?:hair|hari|bang|ponytail|twin|ahoge|braid|fringe|locks|nape|ribbon|bow|tie|cape|cloak|scarf|tail|ear|wing|tassel|feather|lace|dogtag|gongpai|pendant|charm|lanyard|plume|piaodai|bn_l_bear|lalian|hipstrap|bell|pompom|beard|moustache|mustache|whisker)/i;
const FLOPPY_CAP_PATTERN = /^cap[._-]?0*[2-9]\d*(?:[._-].*)?$/i;
const EAR_PATTERN = /(?:^|[_.-])ear(?:[_.\d-]|[lr]|$)/i;
const CLOTH_DEFLECT_PATTERN = /(?:cloth|dress|coat|apron|hem|belt|jacket)/i;
const JACKET_PATTERN = /^(?:bn_[lrm]_(?:callor[a-z]?|cloth[a-z]?)_|shibahu_jacket[a-i]\d)/i;
const HOODIE_HEM_PATTERN = /^hoody[.][lr](?:_\d+)?$/i;
const TIP_PATTERN = /_end(?:_\d+)?$/i;
const EXCLUDE_PATTERN = /(?:root|eye|lid|brow|lip|jaw|mouth|cheek|nose|tongue|teeth|thumb|pinky|finger|toe|ik|target|pole|socket|weapon|prop|push|avg|sub|twist|booba|butt|hoody|collar|callor|cloth|sleeve|cuff|dress|coat|jacket|belt|apron|hem)/i;
const HARD_EXCLUDE_PATTERN = /(?:root|eye|lid|brow|lip|jaw|mouth|cheek|nose|tongue|teeth|thumb|pinky|finger|toe|ik|target|pole|socket|weapon|prop|push|avg|sub|twist|booba|butt|hoody|collar|callor|sleeve|cuff)/i;

interface SpringJoint {
  node: THREE.Object3D;
  parent: THREE.Object3D;
  interveningParents: THREE.Object3D[];
  upperCloth: boolean;
  restLocalQuat: THREE.Quaternion;
  boneAxis: THREE.Vector3;
  boneLength: number;
  stiffness: number;
  drag: number;
  maxAngle: number;
  maxDeflectAngle: number;
  cosMaxAngle: number;
  cosMaxDeflectAngle: number;
  isSkirt: boolean;
  deflectOnly: boolean;
  colliderRadii: Float32Array;
  currentTail: THREE.Vector3;
  prevTail: THREE.Vector3;
}

interface SphereCollider {
  node: THREE.Object3D;
  localOffset: THREE.Vector3;
  radius: number;
  isLeg: boolean;
  isArm?: boolean;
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
const _midPos = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _hipsQuat = new THREE.Quaternion();
const _up = new THREE.Vector3();
const _down = new THREE.Vector3();
const _restLegDir = new THREE.Vector3();
const _legDir = new THREE.Vector3();

function tuningFor(name: string, deflectOnly: boolean, upperCloth: boolean) {
  if (HOODIE_HEM_PATTERN.test(name)) {
    return { stiffness: 48, drag: 0.32, maxAngle: 0.2, maxDeflectAngle: 0.35, isSkirt: true, deflectOnly };
  }
  if (SKIRT_PATTERN.test(name) || deflectOnly) {
    const maxDeflectAngle = /^Shibahu_Jacket/i.test(name) ? 0.78 : 1.42;
    return { stiffness: 44, drag: 0.32, maxAngle: 0.38, maxDeflectAngle, isSkirt: true, deflectOnly };
  }
  if (upperCloth) {
    return { stiffness: 42, drag: 0.32, maxAngle: 0.22, maxDeflectAngle: 0.52, isSkirt: false, deflectOnly };
  }
  if (/cape|cloak/i.test(name)) {
    return { stiffness: 36, drag: 0.3, maxAngle: 0.34, maxDeflectAngle: 0.9, isSkirt: false, deflectOnly: false };
  }
  if (/beard|moustache|mustache|whisker/i.test(name)) {
    return { stiffness: 44, drag: 0.34, maxAngle: 0.16, maxDeflectAngle: 0.38, isSkirt: false, deflectOnly: false };
  }
  if (/ribbon|scarf|tie|tassel|dogtag|gongpai|pendant|charm|lanyard|piaodai|bn_l_bear|lalian|hipstrap|bell|pompom/i.test(name)) {
    return { stiffness: 28, drag: 0.26, maxAngle: 0.45, maxDeflectAngle: 0.85, isSkirt: false, deflectOnly: false };
  }
  if (FLOPPY_CAP_PATTERN.test(name)) {
    return { stiffness: 32, drag: 0.28, maxAngle: 0.28, maxDeflectAngle: 0.55, isSkirt: false, deflectOnly: false };
  }
  if (/tail|wing|ear/i.test(name)) {
    return { stiffness: 38, drag: 0.24, maxAngle: 0.42, maxDeflectAngle: 0.65, isSkirt: false, deflectOnly: false };
  }
  // Hair / bangs / ponytail / twin tails
  return { stiffness: 34, drag: 0.28, maxAngle: 0.38, maxDeflectAngle: 0.85, isSkirt: false, deflectOnly: false };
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
  upperChest?: THREE.Object3D;
  spine?: THREE.Object3D;
  hips?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftUpperArm?: THREE.Object3D;
  rightUpperArm?: THREE.Object3D;
  leftLowerArm?: THREE.Object3D;
  rightLowerArm?: THREE.Object3D;
  leftUpperLeg?: THREE.Object3D;
  rightUpperLeg?: THREE.Object3D;
  leftLowerLeg?: THREE.Object3D;
  rightLowerLeg?: THREE.Object3D;
  height: number;
}): SpringPhysicsSystem | undefined {
  const {
    root, skeletons, exclude,
    head, chest, upperChest, spine, hips,
    leftHand, rightHand, leftUpperArm, rightUpperArm, leftLowerArm, rightLowerArm,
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
  const deflectOnlySet = new Set<THREE.Object3D>();
  const upperClothSet = new Set<THREE.Object3D>();
  const hipsY = hips?.parent ? hips.getWorldPosition(new THREE.Vector3()).y : height * 0.52;
  const nonTorsoAncestors = new Set<THREE.Object3D>(exclude);
  for (const torsoOrLeg of [hips, spine, chest, upperChest, leftUpperLeg, rightUpperLeg, leftLowerLeg, rightLowerLeg]) {
    if (torsoOrLeg) nonTorsoAncestors.delete(torsoOrLeg);
  }
  const hasAncestorIn = (node: THREE.Object3D, targets: ReadonlySet<THREE.Object3D | undefined>) => {
    for (let p = node.parent; p && p !== root; p = p.parent) {
      if (targets.has(p)) return true;
    }
    return false;
  };
  const jacketAnchors = new Set([spine, chest, upperChest, leftUpperArm, rightUpperArm]);
  const handAncestors = new Set<THREE.Object3D>();
  if (leftHand?.parent) handAncestors.add(leftHand);
  if (rightHand?.parent) handAncestors.add(rightHand);

  const isArticulatedEar = (bone: THREE.Bone) => (
    bone.children.some((c) => allBones.has(c as THREE.Bone) && EAR_PATTERN.test(rawBoneName(c)))
    || (bone.parent !== null && EAR_PATTERN.test(rawBoneName(bone.parent)))
  );

  for (const bone of allBones) {
    if (exclude.has(bone)) continue;
    if (hasAncestorIn(bone, handAncestors)) continue;
    const name = rawBoneName(bone);
    if (TIP_PATTERN.test(name) && !/^Bn_[lr]_clothE_end_\d+$/i.test(name)) continue;
    if (FLOPPY_CAP_PATTERN.test(name) && !EXCLUDE_PATTERN.test(name)) {
      secondarySet.add(bone);
      continue;
    }
    if ((SKIRT_PATTERN.test(name) || SECONDARY_PATTERN.test(name)) && !EXCLUDE_PATTERN.test(name)) {
      // Skip single-bone rigid human ears (e.g. Ear.L/Ear.R) while keeping multi-segment animal ears.
      if (EAR_PATTERN.test(name) && !/hair|ribbon|ring|drop|charm|pendant|tassel|bell/i.test(name) && !isArticulatedEar(bone)) {
        continue;
      }
      secondarySet.add(bone);
      continue;
    }
    if (HOODIE_HEM_PATTERN.test(name) && bone.parent === hips) {
      secondarySet.add(bone);
      deflectOnlySet.add(bone);
      continue;
    }
    if (!CLOTH_DEFLECT_PATTERN.test(name) && !JACKET_PATTERN.test(name)) continue;
    const child = bone.children.find((node) => allBones.has(node as THREE.Bone));
    const y = bone.getWorldPosition(new THREE.Vector3()).y;
    const hangsAtWaist = child && !HARD_EXCLUDE_PATTERN.test(name) && !hasAncestorIn(bone, nonTorsoAncestors)
      && y <= hipsY + height * 0.16 && child.getWorldPosition(new THREE.Vector3()).y < y - height * 0.007;
    if (hangsAtWaist) {
      secondarySet.add(bone);
      deflectOnlySet.add(bone);
    } else if (JACKET_PATTERN.test(name) && hasAncestorIn(bone, jacketAnchors)) {
      secondarySet.add(bone);
      upperClothSet.add(bone);
    }
  }
  // Include leaf segments of waist cloth such as Shibahu's belt strap.
  for (const bone of allBones) {
    if (exclude.has(bone) || secondarySet.has(bone) || !bone.parent || !deflectOnlySet.has(bone.parent)) continue;
    const name = rawBoneName(bone);
    if (TIP_PATTERN.test(name)) continue;
    const childBones = bone.children.filter((c) => (c as THREE.Bone).isBone);
    if (childBones.length === 0 && CLOTH_DEFLECT_PATTERN.test(name) && !HARD_EXCLUDE_PATTERN.test(name)) {
      secondarySet.add(bone);
      deflectOnlySet.add(bone);
    }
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

    const localAxis = new THREE.Vector3();
    let boneLength = fallbackLen;

    const nodePos = node.getWorldPosition(new THREE.Vector3());
    const inverseWorld = node.getWorldQuaternion(new THREE.Quaternion()).invert();
    const name = rawBoneName(node);
    const children = node.children.filter((child) => allBones.has(child as THREE.Bone));
    const movingChildren = children.filter((child) => secondarySet.has(child));
    if (HOODIE_HEM_PATTERN.test(name)) {
      // The weighted hoodie hem hangs below its leaf joint.
      localAxis.set(0, -1, 0);
    } else {
      let totalLength = 0;
      let spans = 0;
      for (let child of movingChildren.length ? movingChildren : children) {
        const point = child.getWorldPosition(new THREE.Vector3());
        // Walk past co-located pivots to measure the actual strand.
        while (nodePos.distanceToSquared(point) <= (height * 0.012) ** 2) {
          const next = child.children.find((candidate) => allBones.has(candidate as THREE.Bone));
          if (!next) break;
          child = next;
          child.getWorldPosition(point);
        }
        point.sub(nodePos);
        const length = point.length();
        if (length <= 1e-4) continue;
        localAxis.addScaledVector(point, 1 / length);
        totalLength += length;
        spans++;
      }
      if (spans > 0 && localAxis.lengthSq() > 1e-8) {
        boneLength = THREE.MathUtils.clamp(totalLength / spans, fallbackLen * 0.7, height * 0.32);
      } else {
        localAxis.copy(nodePos).sub(parent.getWorldPosition(new THREE.Vector3()));
        const length = localAxis.length();
        if (length > 1e-4) boneLength = THREE.MathUtils.clamp(length * 0.7, fallbackLen * 0.65, height * 0.14);
        else localAxis.set(0, -1, 0);
      }
    }
    localAxis.applyQuaternion(inverseWorld).normalize();
    const worldDir = localAxis.clone().applyQuaternion(inverseWorld.invert()).normalize();
    const initialTail = nodePos.addScaledVector(worldDir, boneLength);
    const upperCloth = upperClothSet.has(node);
    const tune = tuningFor(name, deflectOnlySet.has(node), upperCloth);
    if (!tune.isSkirt && movingChildren.length > 1) {
      // Each branch adds its own secondary motion after this weighted fork moves.
      tune.maxAngle = Math.min(tune.maxAngle, 0.18);
      tune.maxDeflectAngle = Math.min(tune.maxDeflectAngle, 0.32);
    }

    joints.push({
      node,
      parent,
      interveningParents: [],
      upperCloth,
      restLocalQuat: node.quaternion.clone(),
      boneAxis: localAxis,
      boneLength,
      ...tune,
      cosMaxAngle: Math.cos(tune.maxAngle),
      cosMaxDeflectAngle: Math.cos(tune.maxDeflectAngle),
      colliderRadii: new Float32Array(0),
      currentTail: initialTail.clone(),
      prevTail: initialTail.clone(),
    });
  }

  if (joints.length === 0) return undefined;

  // Build head, torso, pelvis, and overlapping leg/knee colliders so hair, skirts & waist cloth push OUTWARD cleanly
  const colliders: SphereCollider[] = [];
  // Offsets are anatomical world distances at bind, including on models exported in centimeters.
  const torso = upperChest?.parent ? upperChest : chest?.parent ? chest : spine;
  for (const [node, y, radius, isLeg] of [
    [head, 0.055, 0.092, false], [torso, 0.04, 0.11, false], [hips, -0.015, 0.092, true],
  ] as const) {
    if (!node?.parent) continue;
    const center = node.getWorldPosition(new THREE.Vector3());
    center.y += height * y;
    colliders.push({ node, localOffset: node.worldToLocal(center), radius: height * radius, isLeg });
  }
  if (upperClothSet.size > 0) {
    for (const [arm, elbow, hand] of [[leftUpperArm, leftLowerArm, leftHand], [rightUpperArm, rightLowerArm, rightHand]]) {
      for (const [node, tip, radius] of [[arm, elbow, 0.044], [elbow, hand, 0.036]] as const) {
        if (!node?.parent || !tip?.parent) continue;
        const start = node.getWorldPosition(new THREE.Vector3());
        const end = tip.getWorldPosition(new THREE.Vector3());
        for (const t of [0.2, 0.62]) {
          const localOffset = node.worldToLocal(new THREE.Vector3().lerpVectors(start, end, t));
          colliders.push({ node, localOffset, radius: height * radius, isLeg: false, isArm: true });
        }
      }
    }
  }
  for (const [upper, lower] of [[leftUpperLeg, leftLowerLeg], [rightUpperLeg, rightLowerLeg]] as const) {
    if (!upper?.parent) continue;
    colliders.push({ node: upper, localOffset: new THREE.Vector3(0, 0, 0), radius: height * 0.06, isLeg: true });
    if (lower?.parent) {
      const uPos = upper.getWorldPosition(new THREE.Vector3());
      const lPos = lower.getWorldPosition(new THREE.Vector3());
      for (const [t, rScale] of [[0.28, 0.058], [0.56, 0.055], [0.84, 0.052]] as const) {
        const ptWorld = uPos.clone().lerp(lPos, t);
        colliders.push({ node: upper, localOffset: upper.worldToLocal(ptWorld), radius: height * rScale, isLeg: true });
      }
      const shinWorldDir = lPos.clone().sub(uPos);
      if (shinWorldDir.lengthSq() > 1e-6) {
        shinWorldDir.normalize();
        const kneeWorld = lPos.clone().addScaledVector(shinWorldDir, height * 0.045);
        colliders.push({ node: lower, localOffset: lower.worldToLocal(kneeWorld), radius: height * 0.05, isLeg: true });
      }
    }
  }

  // Cap each joint's rest-pose collider radius just below its bind clearance so bangs, hair, skirts & cloth never bloat at rest
  const colliderCenters = colliders.map(() => new THREE.Vector3());
  for (const j of joints) {
    j.colliderRadii = new Float32Array(colliders.length);
    j.node.getWorldPosition(_headPos);
    _midPos.lerpVectors(_headPos, j.currentTail, 0.55);
    for (let c = 0; c < colliders.length; c++) {
      const col = colliders[c];
      _colliderCenter.copy(col.localOffset).applyMatrix4(col.node.matrixWorld);
      const dMid = _midPos.distanceTo(_colliderCenter);
      const dTail = j.currentTail.distanceTo(_colliderCenter);
      const restDist = Math.min(dMid, dTail);
      j.colliderRadii[c] = Math.min(col.radius, Math.max(0, restDist - height * 0.0025));
    }
  }

  const jointNodes = new Set(joints.map((j) => j.node));
  const kinematicLeaves: Array<THREE.Object3D | undefined> = [hips];
  for (const col of colliders) kinematicLeaves.push(col.node);
  for (const j of joints) {
    let parent: THREE.Object3D | null = j.parent;
    while (parent && parent !== root && !jointNodes.has(parent)) {
      j.interveningParents.unshift(parent);
      parent = parent.parent;
    }
    if (!parent || !jointNodes.has(parent)) {
      kinematicLeaves.push(j.parent);
      j.interveningParents.length = 0;
    }
  }
  const kinematicNodes = collectChainAncestors(root, kinematicLeaves);
  const skirtJoints = new Set(joints.filter((joint) => joint.isSkirt).map((joint) => joint.node));
  const skirtRoots = new Set(joints.filter((joint) => {
    if (!joint.isSkirt || skirtJoints.has(joint.parent)) return false;
    // Keep followThighs focused on hip/waist skirt & belt panels rather than upper-torso jacket flaps
    return !joint.deflectOnly || joint.node.getWorldPosition(_headPos).y <= hipsY + height * 0.14;
  }));
  const restHipsInverse = hips?.getWorldQuaternion(new THREE.Quaternion()).invert() ?? new THREE.Quaternion();
  const hipsUp = new THREE.Vector3(0, 1, 0).applyQuaternion(restHipsInverse);
  const thighs = [[leftUpperLeg, leftLowerLeg], [rightUpperLeg, rightLowerLeg]].flatMap(([upper, lower]) => {
    if (!upper?.parent || !lower?.parent || !hips?.parent || skirtRoots.size === 0) return [];
    const hip = upper.getWorldPosition(new THREE.Vector3());
    const restDirection = lower.getWorldPosition(new THREE.Vector3()).sub(hip);
    if (restDirection.lengthSq() < 1e-8) return [];
    restDirection.normalize().applyQuaternion(restHipsInverse);
    return [{ upper, lower, hip, restDirection, swing: new THREE.Vector3(), side: new THREE.Vector3(), angle: 0 }];
  });

  function followThighs(joint: SpringJoint) {
    // Use the thigh swing for panels that the leg has already passed through between frames.
    _midPos.copy(_headPos).addScaledVector(_restDir, joint.boneLength * 0.55);
    _restRadial.subVectors(_midPos, _pelvisPos).addScaledVector(_up, -_restRadial.dot(_up)).normalize();
    let required = 0;
    let axis: THREE.Vector3 | undefined;
    for (const thigh of thighs) {
      if (thigh.angle <= 0) continue;
      const facing = THREE.MathUtils.smoothstep(_restRadial.dot(thigh.swing), -0.12, 0.72);
      const sideDistance = Math.abs(_pushDir.subVectors(_midPos, thigh.hip).dot(thigh.side));
      const proximity = 1 - THREE.MathUtils.smoothstep(sideDistance, height * 0.04, height * 0.12);
      const clearance = 0.2 * THREE.MathUtils.smoothstep(thigh.angle, 0.04, 0.45);
      const angle = Math.min(joint.maxDeflectAngle, (thigh.angle + clearance) * facing * proximity);
      if (angle <= required) continue;
      const solvedAngle = Math.atan2(_toTail.dot(thigh.swing), _toTail.dot(_down))
        - Math.atan2(_restDir.dot(thigh.swing), _restDir.dot(_down));
      if (angle > solvedAngle) {
        required = angle;
        axis = thigh.side;
      }
    }
    if (axis) _toTail.copy(_restDir).applyAxisAngle(axis, required);
  }

  function reset() {
    for (const j of joints) j.node.quaternion.copy(j.restLocalQuat);
    root.updateMatrixWorld(true);
    for (const j of joints) {
      j.node.matrixWorld.decompose(_headPos, _restWorldQuat, _tmpScale);
      _restDir.copy(j.boneAxis).applyQuaternion(_restWorldQuat).normalize();
      j.currentTail.copy(_headPos).addScaledVector(_restDir, j.boneLength);
      j.prevTail.copy(j.currentTail);
    }
  }

  function update(dt: number) {
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const stepScale = safeDt * 60;
    const damping = Math.pow(0.74, stepScale);
    const clothAlpha = 1 - Math.exp(-26 * safeDt);
    // Update only collider and spring-root ancestor chains rather than traversing the full rig
    updateOrderedMatrices(root, kinematicNodes);

    const hasPelvis = Boolean(hips?.parent);
    if (hasPelvis) {
      hips!.matrixWorld.decompose(_pelvisPos, _hipsQuat, _tmpScale);
      _up.copy(hipsUp).applyQuaternion(_hipsQuat);
      _down.copy(_up).negate();
    }
    for (const thigh of thighs) {
      thigh.hip.setFromMatrixPosition(thigh.upper.matrixWorld);
      _legDir.setFromMatrixPosition(thigh.lower.matrixWorld).sub(thigh.hip).normalize();
      _restLegDir.copy(thigh.restDirection).applyQuaternion(_hipsQuat);
      thigh.swing.subVectors(_legDir, _restLegDir).addScaledVector(_up, -thigh.swing.dot(_up));
      if (thigh.swing.lengthSq() < 1e-8) {
        thigh.angle = 0;
        continue;
      }
      thigh.swing.normalize();
      thigh.side.crossVectors(_down, thigh.swing);
      thigh.angle = Math.atan2(_legDir.dot(thigh.swing), _legDir.dot(_down))
        - Math.atan2(_restLegDir.dot(thigh.swing), _restLegDir.dot(_down));
    }
    for (let c = 0; c < colliders.length; c++) {
      colliderCenters[c].copy(colliders[c].localOffset).applyMatrix4(colliders[c].node.matrixWorld);
    }

    for (const j of joints) {
      // Refresh passive pivots after their simulated ancestors have moved this frame.
      for (const parent of j.interveningParents) {
        if (parent.matrixAutoUpdate) parent.updateMatrix();
        parent.matrixWorld.multiplyMatrices(parent.parent!.matrixWorld, parent.matrix);
      }
      j.parent.matrixWorld.decompose(_tmpPos, _parentWorldQuat, _tmpScale);
      _restWorldQuat.copy(_parentWorldQuat).multiply(j.restLocalQuat);
      _headPos.copy(j.node.position).applyMatrix4(j.parent.matrixWorld);
      _restDir.copy(j.boneAxis).applyQuaternion(_restWorldQuat).normalize();

      if (j.deflectOnly) {
        // Deflect-only cloth stays crisp at rest and recovers directly toward restTail when leg clears
        const restTailX = _headPos.x + _restDir.x * j.boneLength;
        const restTailY = _headPos.y + _restDir.y * j.boneLength;
        const restTailZ = _headPos.z + _restDir.z * j.boneLength;
        const alpha = clothAlpha;
        _nextTail.copy(j.currentTail);
        _nextTail.x += (restTailX - _nextTail.x) * alpha;
        _nextTail.y += (restTailY - _nextTail.y) * alpha;
        _nextTail.z += (restTailZ - _nextTail.z) * alpha;
      } else {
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
      }

      _toTail.subVectors(_nextTail, _headPos);
      if (_toTail.lengthSq() < 1e-8) _toTail.copy(_restDir);
      else _toTail.normalize();

      // Limit the free swing before the body and clothing constraints.
      if (!j.deflectOnly) {
        const swayDot = THREE.MathUtils.clamp(_restDir.dot(_toTail), -1, 1);
        // Retain the exact angle test at the rounding boundary of cos/acos.
        const swayAngle = swayDot <= j.cosMaxAngle + Number.EPSILON ? Math.acos(swayDot) : 0;
        if (swayAngle > j.maxAngle) {
          _deltaQuat.setFromUnitVectors(_restDir, _toTail);
          _deltaQuat.slerp(_targetWorldQuat.identity(), 1 - j.maxAngle / swayAngle);
          _toTail.copy(_restDir).applyQuaternion(_deltaQuat).normalize();
        }
      }
      _nextTail.copy(_headPos).addScaledVector(_toTail, j.boneLength);

      // Step 2: Skirt guard — prevent skirt bones from collapsing inward closer to the pelvis centerline than their rest cone
      if (j.isSkirt && !j.deflectOnly && hasPelvis) {
        const restTailX = _headPos.x + _restDir.x * j.boneLength;
        const restTailZ = _headPos.z + _restDir.z * j.boneLength;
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
          _nextTail.copy(_headPos).addScaledVector(_toTail, j.boneLength);
        }
      }

      // Step 3: Push BOTH midpoint and tail outside colliding body/leg spheres (colliders override sway limit)
      // Only a collision changes the segment tested by subsequent spheres.
      _midPos.lerpVectors(_headPos, _nextTail, 0.55);
      for (let c = 0; c < colliders.length; c++) {
        const col = colliders[c];
        if ((j.deflectOnly && !col.isLeg) || (col.isArm && !j.upperCloth)) continue;
        const radius = j.colliderRadii[c];
        const center = colliderCenters[c];
        const rSq = radius * radius;
        // Check mid-segment (catches upper thigh poking through middle of long skirt panels)
        let distSq = _midPos.distanceToSquared(center);
        if (distSq < rSq && distSq > 1e-8) {
          _pushDir.subVectors(_midPos, center).normalize();
          _midPos.copy(center).addScaledVector(_pushDir, radius);
          _toTail.subVectors(_midPos, _headPos);
          if (_toTail.lengthSq() > 1e-8) {
            _toTail.normalize();
            _nextTail.copy(_headPos).addScaledVector(_toTail, j.boneLength);
          }
          _midPos.lerpVectors(_headPos, _nextTail, 0.55);
        }
        // Check tail tip
        distSq = _nextTail.distanceToSquared(center);
        if (distSq < rSq && distSq > 1e-8) {
          _pushDir.subVectors(_nextTail, center).normalize();
          _nextTail.copy(center).addScaledVector(_pushDir, radius);
          _toTail.subVectors(_nextTail, _headPos).normalize();
          _nextTail.copy(_headPos).addScaledVector(_toTail, j.boneLength);
          _midPos.lerpVectors(_headPos, _nextTail, 0.55);
        }
      }

      if (thighs.length && skirtRoots.has(j)) followThighs(j);

      // Limit the rotation of each joint around its rest direction.
      const dot = THREE.MathUtils.clamp(_restDir.dot(_toTail), -1, 1);
      _deltaQuat.setFromUnitVectors(_restDir, _toTail);
      const angle = dot <= j.cosMaxDeflectAngle + Number.EPSILON ? Math.acos(dot) : 0;
      if (angle > j.maxDeflectAngle) {
        _deltaQuat.slerp(_targetWorldQuat.identity(), 1 - j.maxDeflectAngle / angle);
        _toTail.copy(_restDir).applyQuaternion(_deltaQuat).normalize();
      }

      j.prevTail.copy(j.currentTail);
      j.currentTail.copy(_headPos).addScaledVector(_toTail, j.boneLength);

      _targetWorldQuat.copy(_deltaQuat).multiply(_restWorldQuat);
      _invParentQuat.copy(_parentWorldQuat).invert();
      j.node.quaternion.copy(_invParentQuat.multiply(_targetWorldQuat).normalize());
      j.node.updateMatrix();
      j.node.matrixWorld.multiplyMatrices(j.parent.matrixWorld, j.node.matrix);
    }
  }

  return {
    chainCount: Math.max(1, chainRoots),
    update,
    reset,
  };
}
