/**
 * MotionRig — Applies imported VRMA/GLB keyframe tracks onto humanoid skeletons
 * with smooth blend-out and full auxiliary bone rest restoration (neck, hands, feet, chest).
 *
 * CALLING SPEC:
 *   createMotionRig(root, bones, height) -> { bones: MotionBone[], apply(frame, dt) }
 *   Side effects: Updates bone quaternions and root vertical lift on each frame.
 */
import { MathUtils, Quaternion, type Object3D } from 'three';
import { MOTION_BONES } from '../../desktop/motion-format.mjs';
import type { MotionBone } from '../types/motions';
import type { ChoreographyFrame, ChoreographyStepFrame } from './choreography';

// Auxiliary bones not continuously overwritten by procedural PoseTargets must reset on clip exit
const AUXILIARY_BONES = new Set<MotionBone>([
  'chest', 'upperChest', 'neck', 'leftShoulder', 'rightShoulder',
  'leftHand', 'rightHand', 'leftFoot', 'rightFoot', 'leftToes', 'rightToes',
]);

export function createMotionRig(
  root: Object3D,
  bones: Partial<Record<MotionBone, Object3D>>,
  height: number,
  relaxedRotations: Partial<Record<MotionBone, Quaternion>> = {},
) {
  const bindings = (MOTION_BONES as MotionBone[]).flatMap((bone) => {
    const node = bones[bone];
    if (!node?.parent) return [];
    return [{
      bone,
      node,
      parentInverse: node.parent.getWorldQuaternion(new Quaternion()).invert(),
      worldRest: node.getWorldQuaternion(new Quaternion()),
      localRest: node.quaternion.clone(),
    }];
  });
  const first = new Quaternion();
  const second = new Quaternion();
  let wasActive = false;

  function sample(frame: ChoreographyStepFrame | null, binding: typeof bindings[number], target: Quaternion, useRestForMissingTracks: boolean) {
    const channel = frame?.clip?.channels.get(binding.bone);
    if (channel) return target.fromArray(channel.evaluate(frame!.time)).premultiply(binding.parentInverse).multiply(binding.worldRest);
    if (useRestForMissingTracks) return target.copy(relaxedRotations[binding.bone] ?? binding.localRest);
    return target.copy(AUXILIARY_BONES.has(binding.bone) ? binding.localRest : binding.node.quaternion);
  }

  return {
    bones: bindings.map(({ bone }) => bone),
    apply(frame: ChoreographyFrame | null, dt: number, useRestForMissingTracks = false) {
      if (!frame?.from?.clip && !frame?.to?.clip && !wasActive) return;
      for (const binding of bindings) {
        if (!frame || (!frame.from?.clip && !frame.to?.clip)) {
          if (AUXILIARY_BONES.has(binding.bone)) {
            binding.node.quaternion.copy(binding.localRest);
          }
          continue;
        }
        // Track-only clips need a neutral pose for unkeyed joints to release the previous action.
        sample(frame.from, binding, first, useRestForMissingTracks);
        sample(frame.to, binding, second, useRestForMissingTracks);
        binding.node.quaternion.slerpQuaternions(first, second, frame.blend);
      }
      const fromPos = frame?.from?.clip?.channels.get('rootPos');
      const toPos = frame?.to?.clip?.channels.get('rootPos');
      if (fromPos || toPos) {
        const fv = fromPos ? fromPos.evaluate(frame!.from!.time) : null;
        const tv = toPos ? toPos.evaluate(frame!.to!.time) : null;
        const fx = fv ? MathUtils.clamp(fv[0] * height, -0.55, 0.55) : root.position.x;
        const fy = fv ? MathUtils.clamp(fv[1] * height, -0.26, 0.65) : root.position.y;
        const fz = fv ? MathUtils.clamp(fv[2] * height, -0.45, 0.45) : root.position.z;
        const tx = tv ? MathUtils.clamp(tv[0] * height, -0.55, 0.55) : root.position.x;
        const ty = tv ? MathUtils.clamp(tv[1] * height, -0.26, 0.65) : root.position.y;
        const tz = tv ? MathUtils.clamp(tv[2] * height, -0.45, 0.45) : root.position.z;
        root.position.x = MathUtils.damp(root.position.x, MathUtils.lerp(fx, tx, frame!.blend), 24, dt);
        root.position.y = MathUtils.damp(root.position.y, MathUtils.lerp(fy, ty, frame!.blend), 28, dt);
        root.position.z = MathUtils.damp(root.position.z, MathUtils.lerp(fz, tz, frame!.blend), 24, dt);
      } else {
        const from = frame?.from?.clip?.channels.get('lift');
        const to = frame?.to?.clip?.channels.get('lift');
        if (from || to) {
          const value = MathUtils.lerp(
            from ? from.evaluate(frame!.from!.time)[0] * height : root.position.y,
            to ? to.evaluate(frame!.to!.time)[0] * height : root.position.y,
            frame!.blend,
          );
          root.position.y = MathUtils.damp(root.position.y, value, 28, dt);
        }
        root.position.z = MathUtils.damp(root.position.z, 0, 14, dt);
      }
      wasActive = Boolean(frame?.from?.clip || frame?.to?.clip);
    },
  };
}
