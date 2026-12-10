import * as THREE from 'three';
import type { RetargetBones } from './externalAvatar';
import type { NativeMotionClip } from './nativeMotion';

const _delta = new THREE.Quaternion();
const _twist = new THREE.Quaternion();
const _rotation = new THREE.Quaternion();
const _offset = new THREE.Vector3();
const _direction = new THREE.Vector3();

type AuthoredTracks = Pick<NativeMotionClip, 'rotTracks' | 'posTracks'>;
type Correction = (tracks?: AuthoredTracks) => void;

function nameOf(node: THREE.Object3D): string {
  return typeof node.userData.name === 'string' ? node.userData.name : node.name;
}

function findChild(node: THREE.Object3D, pattern: RegExp): THREE.Object3D | undefined {
  return node.children.find((child) => (child as THREE.Bone).isBone && pattern.test(nameOf(child)));
}

function twistAngle(quaternion: THREE.Quaternion, axis: THREE.Vector3): number {
  const projected = quaternion.x * axis.x + quaternion.y * axis.y + quaternion.z * axis.z;
  if (Math.abs(projected) + Math.abs(quaternion.w) < 1e-7) return 0;
  // q and -q encode the same pose, so choose the shortest signed twist.
  return 2 * Math.atan2(quaternion.w < 0 ? -projected : projected, Math.abs(quaternion.w));
}

export function createGlbJointCorrectives(bones: RetargetBones): Correction | undefined {
  const corrections: Correction[] = [];

  function bind(node: THREE.Object3D, update: (restRotation: THREE.Quaternion, restPosition: THREE.Vector3) => void) {
    const name = nameOf(node);
    const restRotation = node.quaternion.clone();
    const restPosition = node.position.clone();
    corrections.push((tracks) => {
      const hasRotation = tracks?.rotTracks.has(name);
      const hasPosition = tracks?.posTracks.has(name);
      if (hasRotation || hasPosition) {
        // The native export omits channels that stay at bind pose throughout the clip.
        if (!hasRotation) node.quaternion.copy(restRotation);
        if (!hasPosition) node.position.copy(restPosition);
        return;
      }
      update(restRotation, restPosition);
    });
  }

  function bindTwist(main: THREE.Object3D, tip: THREE.Object3D, kind: string, isDistal: boolean) {
    const twistRoot = findChild(main, new RegExp(`^Bone-[LR]-${kind}-Twist(?:_\\d+)?$`, 'i'));
    if (!twistRoot) return;
    const twistMid = findChild(twistRoot, new RegExp(`^Bone-[LR]-${kind}-Twist1(?:_\\d+)?$`, 'i'));
    const axis = tip.position.clone().normalize();
    const driver = isDistal ? tip : main;
    const inverseRest = driver.quaternion.clone().invert();
    for (const [joint, share] of [[twistRoot, isDistal ? 0.5 : -1], [twistMid, 0.5]] as const) {
      if (!joint) continue;
      const localAxis = joint === twistRoot ? axis : axis.clone().applyQuaternion(twistRoot.quaternion.clone().invert());
      bind(joint, (rest) => {
        if (isDistal) _delta.copy(driver.quaternion).multiply(inverseRest);
        else _delta.copy(inverseRest).multiply(driver.quaternion);
        // Upper segments limit roll at the proximal seam. Lower segments spread wrist or ankle roll.
        _rotation.setFromAxisAngle(localAxis, twistAngle(_delta, axis) * share);
        joint.quaternion.multiplyQuaternions(_rotation, rest);
      });
    }
  }

  function bindBend(main: THREE.Object3D, tip: THREE.Object3D, kind: 'elbow' | 'knee') {
    const inverseRest = main.quaternion.clone().invert();
    const axis = tip.position.clone().normalize();
    const length = tip.position.length();
    const correctiveName = new RegExp(`^Bn_[lr]_${kind}(Avg|Push)_`, 'i');
    for (const joint of main.children) {
      if (!(joint as THREE.Bone).isBone) continue;
      const name = nameOf(joint);
      const mode = correctiveName.exec(name)?.[1].toLowerCase();
      const sleeve = kind === 'elbow' && /^Shibahu_(?:Left|Right)ArmSub(?:_\d+)?$/i.test(name);
      if (!mode && !sleeve) continue;
      bind(joint, (restRotation, restPosition) => {
        _delta.copy(inverseRest).multiply(main.quaternion);
        _twist.setFromAxisAngle(axis, -twistAngle(_delta, axis));
        const inverseBend = _delta.multiply(_twist).invert();
        _rotation.identity().slerp(inverseBend, 0.5);
        joint.quaternion.multiplyQuaternions(_rotation, restRotation);
        joint.position.copy(restPosition).applyQuaternion(_rotation);
        if (mode) {
          // The bisector points into the bend in the posed lower bone's frame.
          _direction.copy(axis).sub(_offset.copy(axis).applyQuaternion(inverseBend)).normalize();
          const halfAngle = _rotation.angleTo(_twist.identity());
          const distance = Math.min(0.42, Math.tan(halfAngle) * (kind === 'elbow' ? 0.18 : 0.13));
          joint.position.addScaledVector(_direction, length * distance * (mode === 'avg' ? 1 : -0.38));
        }
      });
    }
  }

  function bindShoulder(upper: THREE.Object3D) {
    const shoulder = findChild(upper, /^Bn_[lr]_upperArmPush_/i);
    if (!shoulder) return;
    const inverseRest = upper.quaternion.clone().invert();
    bind(shoulder, (restRotation, restPosition) => {
      _delta.copy(inverseRest).multiply(upper.quaternion).invert();
      _rotation.identity().slerp(_delta, 0.6);
      shoulder.quaternion.multiplyQuaternions(_rotation, restRotation);
      shoulder.position.copy(restPosition).applyQuaternion(_rotation);
    });
  }

  function bindCuffs(forearm: THREE.Object3D, hand: THREE.Object3D) {
    const twistRoot = findChild(forearm, /^Bone-[LR]-ForeArm-Twist(?:_\d+)?$/i);
    const cuffParent = twistRoot && findChild(twistRoot, /^Bone-[LR]-ForeArm-Twist1(?:_\d+)?$/i);
    if (!cuffParent) return;
    const relative = cuffParent.getWorldQuaternion(new THREE.Quaternion()).invert()
      .multiply(forearm.getWorldQuaternion(new THREE.Quaternion()));
    const relativeInverse = relative.clone().invert();
    const pivot = cuffParent.worldToLocal(hand.getWorldPosition(new THREE.Vector3()));
    const axis = hand.position.clone().normalize();
    const inverseRest = hand.quaternion.clone().invert();
    for (const cuff of cuffParent.children) {
      if (!/^Bn_[lr]_hand[DU]_/i.test(nameOf(cuff))) continue;
      bind(cuff, (restRotation, restPosition) => {
        _delta.copy(hand.quaternion).multiply(inverseRest);
        _twist.setFromAxisAngle(axis, -twistAngle(_delta, axis));
        _delta.multiply(_twist).premultiply(relative).multiply(relativeInverse);
        _rotation.identity().slerp(_delta, 0.35);
        cuff.quaternion.multiplyQuaternions(_rotation, restRotation);
        cuff.position.copy(restPosition).sub(pivot).applyQuaternion(_rotation).add(pivot);
      });
    }
  }

  for (const [arm, forearm, hand, thigh, shin, foot] of [
    [bones.leftUpperArm, bones.leftLowerArm, bones.leftHand, bones.leftUpperLeg, bones.leftLowerLeg, bones.leftFoot],
    [bones.rightUpperArm, bones.rightLowerArm, bones.rightHand, bones.rightUpperLeg, bones.rightLowerLeg, bones.rightFoot],
  ] as const) {
    if (forearm.parent === arm) {
      bindTwist(arm, forearm, 'UpperArm', false);
      bindShoulder(arm);
    }
    if (hand?.parent === forearm) {
      bindTwist(forearm, hand, 'ForeArm', true);
      bindBend(forearm, hand, 'elbow');
      bindCuffs(forearm, hand);
    }
    if (shin.parent === thigh) bindTwist(thigh, shin, 'Thigh', false);
    if (foot?.parent === shin) {
      bindTwist(shin, foot, 'Calf', true);
      bindBend(shin, foot, 'knee');
    }
  }

  if (corrections.length === 0) return undefined;
  return (tracks) => {
    for (const correct of corrections) correct(tracks);
  };
}
