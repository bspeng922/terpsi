/**
 * FootIk — Analytical 2-Bone Leg IK ground-contact stabilizer for VRM and GLB humanoid rigs.
 * Prevents feet from sinking below the stage floor plane during deep squats, bass drops,
 * or imported motion retargeting across mismatched leg proportions.
 *
 * CALLING SPEC:
 *   createFootIkSolver(root: THREE.Object3D, bones: FootIkBones) -> {
 *     apply(grounded: boolean, dt: number): void,
 *   } | undefined
 *   Side effects: Adjusts upper/lower leg quaternions analytically when a foot penetrates floor plane.
 */
import * as THREE from 'three';
import { collectChainAncestors, updateOrderedMatrices } from './boneChainUtils';

export interface FootIkBones {
  leftUpperLeg?: THREE.Object3D;
  leftLowerLeg?: THREE.Object3D;
  leftFoot?: THREE.Object3D;
  rightUpperLeg?: THREE.Object3D;
  rightLowerLeg?: THREE.Object3D;
  rightFoot?: THREE.Object3D;
}

interface LegChain {
  hip: THREE.Object3D;
  knee: THREE.Object3D;
  ankle: THREE.Object3D;
  upperLen: number;
  lowerLen: number;
  groundY: number;
  blend: number;
}

const _hipPos = new THREE.Vector3();
const _kneePos = new THREE.Vector3();
const _anklePos = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _hipToAnkle = new THREE.Vector3();
const _hipToTarget = new THREE.Vector3();
const _hipToKnee = new THREE.Vector3();
const _kneeToAnkle = new THREE.Vector3();
const _dirUpper = new THREE.Vector3();
const _dirLower = new THREE.Vector3();
const _bendAxis = new THREE.Vector3();
const _qSwing = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qDesiredLocal = new THREE.Quaternion();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();

function rotateWorldDelta(node: THREE.Object3D, worldDelta: THREE.Quaternion, weight: number) {
  if (!node.parent || weight <= 1e-4) return;
  node.matrixWorld.decompose(_position, _qWorld, _scale);
  node.parent.matrixWorld.decompose(_position, _qParentInv, _scale);
  _qParentInv.invert();
  _qDesiredLocal.copy(_qParentInv).multiply(worldDelta).multiply(_qWorld).normalize();
  if (weight >= 0.999) node.quaternion.copy(_qDesiredLocal);
  else node.quaternion.slerp(_qDesiredLocal, weight);
  node.updateMatrixWorld(true);
}

function solveLeg(chain: LegChain, root: THREE.Object3D, grounded: boolean, dt: number) {
  const safeDt = Math.max(0.001, Math.min(dt, 0.08));
  // apply() has already updated both leg chains, including the root's parents.
  _anklePos.setFromMatrixPosition(chain.ankle.matrixWorld);

  const floorY = root.position.y + chain.groundY;
  // Activate smoothly only when ankle clearly penetrates floor plane (avoids jitter/skirt poke during idle)
  const penetration = floorY - _anklePos.y;
  const wantsIk = grounded && penetration > 0.016;
  const targetBlend = wantsIk ? 1 : 0;
  chain.blend = THREE.MathUtils.damp(chain.blend, targetBlend, wantsIk ? 26 : 14, safeDt);
  if (chain.blend < 0.01 || !wantsIk) return;

  _hipPos.setFromMatrixPosition(chain.hip.matrixWorld);
  _kneePos.setFromMatrixPosition(chain.knee.matrixWorld);
  _targetPos.set(_anklePos.x, floorY, _anklePos.z);

  const maxReach = (chain.upperLen + chain.lowerLen) * 0.992;
  const minReach = Math.abs(chain.upperLen - chain.lowerLen) + 0.02;
  _hipToTarget.subVectors(_targetPos, _hipPos);
  const targetDist = THREE.MathUtils.clamp(_hipToTarget.length(), minReach, maxReach);
  if (targetDist < 1e-4) return;

  // Law of cosines for desired interior knee angle
  const a = chain.upperLen;
  const b = chain.lowerLen;
  const cosKnee = THREE.MathUtils.clamp((a * a + b * b - targetDist * targetDist) / (2 * a * b), -1, 1);
  const desiredKneeInterior = Math.acos(cosKnee);

  _hipToKnee.subVectors(_kneePos, _hipPos);
  _kneeToAnkle.subVectors(_anklePos, _kneePos);
  const curUpperLen = _hipToKnee.length();
  const curLowerLen = _kneeToAnkle.length();
  if (curUpperLen < 1e-4 || curLowerLen < 1e-4) return;

  // Current interior angle between (-hipToKnee) and kneeToAnkle
  _dirUpper.copy(_hipToKnee).divideScalar(curUpperLen);
  _dirLower.copy(_kneeToAnkle).divideScalar(curLowerLen);
  const curCos = THREE.MathUtils.clamp(-_dirUpper.dot(_dirLower), -1, 1);
  const curKneeInterior = Math.acos(curCos);

  // Bend axis: perpendicular to leg plane; default to character right (+X in root space) when leg is straight
  _bendAxis.crossVectors(_dirUpper, _dirLower);
  if (_bendAxis.lengthSq() < 1e-5) {
    root.matrixWorld.decompose(_position, _qWorld, _scale);
    _bendAxis.set(1, 0, 0).applyQuaternion(_qWorld);
  } else {
    _bendAxis.normalize();
  }

  // Step 1: Adjust knee flexion angle so hip-to-ankle distance matches targetDist
  const kneeDelta = curKneeInterior - desiredKneeInterior;
  if (Math.abs(kneeDelta) > 1e-4) {
    _qDelta.setFromAxisAngle(_bendAxis, kneeDelta);
    rotateWorldDelta(chain.knee, _qDelta, chain.blend);
  }

  // Step 2: Re-read ankle position and swing hip so ankle lands on _targetPos
  _anklePos.setFromMatrixPosition(chain.ankle.matrixWorld);
  _hipToAnkle.subVectors(_anklePos, _hipPos);
  if (_hipToAnkle.lengthSq() < 1e-6) return;
  _hipToAnkle.normalize();
  _hipToTarget.normalize();
  _qSwing.setFromUnitVectors(_hipToAnkle, _hipToTarget);
  rotateWorldDelta(chain.hip, _qSwing, chain.blend);
}

export function createFootIkSolver(root: THREE.Object3D, bones: FootIkBones) {
  root.updateMatrixWorld(true);
  const chains: LegChain[] = [];
  const trackedLeaves: THREE.Object3D[] = [];

  for (const [hip, knee, ankle] of [
    [bones.leftUpperLeg, bones.leftLowerLeg, bones.leftFoot],
    [bones.rightUpperLeg, bones.rightLowerLeg, bones.rightFoot],
  ] as const) {
    if (!hip?.parent || !knee?.parent || !ankle?.parent) continue;
    const h = hip.getWorldPosition(new THREE.Vector3());
    const k = knee.getWorldPosition(new THREE.Vector3());
    const f = ankle.getWorldPosition(new THREE.Vector3());
    const upperLen = h.distanceTo(k);
    const lowerLen = k.distanceTo(f);
    if (upperLen < 0.04 || lowerLen < 0.04) continue;
    trackedLeaves.push(hip, knee, ankle);
    chains.push({
      hip,
      knee,
      ankle,
      upperLen,
      lowerLen,
      groundY: f.y - root.position.y,
      blend: 0,
    });
  }

  if (chains.length === 0) return undefined;
  const kinematicNodes = collectChainAncestors(root, trackedLeaves);

  return {
    apply(grounded: boolean, dt: number) {
      if (!grounded && chains.every((chain) => chain.blend < 0.01)) return;
      // Update only leg ancestor chains instead of traversing the entire 200+ node avatar hierarchy
      updateOrderedMatrices(root, kinematicNodes);
      for (const chain of chains) {
        solveLeg(chain, root, grounded, dt);
      }
    },
  };
}
