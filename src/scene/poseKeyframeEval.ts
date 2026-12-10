/**
 * PoseKeyframeEval — Pure deterministic evaluator for AI-generated semantic pose keyframes.
 *
 * CALLING SPEC:
 *   evaluatePoseKeyframes(keyframes: readonly PoseKeyframe[], normalizedTime: number)
 *     -> { pose: PosePartial; emotion?: EmotionType }
 *   Side effects: None (pure interpolation math).
 */
import type { PoseKeyframe } from '../types/motions';
import type { EmotionType } from '../types/terpsi';
import type { PosePartial, PoseTargets } from './presetActions';

type NumericPoseJoint = Exclude<keyof PoseTargets, 'spinRoot' | 'rootYaw' | 'leftHandPose' | 'rightHandPose'>;

const REST_DEFAULTS: Partial<Record<NumericPoseJoint, number>> = {
  leftArmZ: 0.22,
  rightArmZ: -0.22,
  leftForearmX: -0.2,
  rightForearmX: -0.2,
  leftLegZ: 0.035,
  rightLegZ: -0.035,
};

const SKIP_KEYS = new Set(['at', 'rootYaw', 'leftHandPose', 'rightHandPose', 'emotion']);

export function evaluatePoseKeyframes(
  keyframes: readonly PoseKeyframe[],
  normalizedTime: number,
): { pose: PosePartial; emotion?: EmotionType } {
  if (!keyframes.length) return { pose: {} };
  const t = Math.min(1, Math.max(0, Number.isFinite(normalizedTime) ? normalizedTime : 0));
  if (keyframes.length === 1 || t <= keyframes[0].at) {
    return toSingleResult(keyframes[0]);
  }
  const last = keyframes[keyframes.length - 1];
  if (t >= last.at) {
    return toSingleResult(last);
  }

  let index = 0;
  while (index < keyframes.length - 2 && keyframes[index + 1].at < t) {
    index += 1;
  }
  const from = keyframes[index];
  const to = keyframes[index + 1];
  const span = Math.max(1e-5, to.at - from.at);
  const u = Math.min(1, Math.max(0, (t - from.at) / span));
  const blend = u * u * (3 - 2 * u);

  const pose: PosePartial = {};
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  for (const key of keys) {
    if (SKIP_KEYS.has(key)) continue;
    const joint = key as NumericPoseJoint;
    const start = from[joint] ?? REST_DEFAULTS[joint] ?? 0;
    const end = to[joint] ?? REST_DEFAULTS[joint] ?? 0;
    pose[joint] = start + (end - start) * blend;
  }

  if (from.rootYaw !== undefined || to.rootYaw !== undefined) {
    const startYaw = from.rootYaw ?? 0;
    const endYaw = to.rootYaw ?? 0;
    pose.rootYaw = startYaw + (endYaw - startYaw) * u;
  }

  const leftHand = u < 0.5 ? (from.leftHandPose ?? to.leftHandPose) : (to.leftHandPose ?? from.leftHandPose);
  const rightHand = u < 0.5 ? (from.rightHandPose ?? to.rightHandPose) : (to.rightHandPose ?? from.rightHandPose);
  if (leftHand) pose.leftHandPose = leftHand;
  if (rightHand) pose.rightHandPose = rightHand;

  const emotion = u < 0.5 ? (from.emotion ?? to.emotion) : (to.emotion ?? from.emotion);
  return { pose, emotion };
}

function toSingleResult(frame: PoseKeyframe): { pose: PosePartial; emotion?: EmotionType } {
  const pose: PosePartial = {};
  for (const [key, value] of Object.entries(frame)) {
    if (key === 'at' || key === 'emotion' || value === undefined) continue;
    (pose as Record<string, unknown>)[key] = value;
  }
  return { pose, emotion: frame.emotion };
}
