export const MOTION_BONES = [
  'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftShoulder', 'rightShoulder',
  'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand',
  'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot',
  'leftToes', 'rightToes',
];
export const STREET_ACTIONS = [
  'dance_popping', 'dance_locking', 'dance_toprock', 'dance_running_man', 'dance_combo',
  'dance_waacking', 'dance_house', 'dance_shuffle', 'dance_ballet_turn',
];
export const BUILTIN_MOTION_IDS = [
  'builtin-nanally-skill', 'builtin-nanally-spin',
  'builtin-lacrimosa-show', 'builtin-shibahu-show',
];
export const MAX_MOTION_SECONDS = 180;
export const MAX_MOTION_KEYS = 64_000;
export const MAX_SEQUENCE_STEPS = 24;
export const MOTION_FILE_MIB = 192;
export const MOTION_FILE_BYTES = MOTION_FILE_MIB * 1024 * 1024;
export const AVATAR_FILE_MIB = 256;
export const AVATAR_FILE_BYTES = AVATAR_FILE_MIB * 1024 * 1024;

export function validateMotionTracks(tracks, duration) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_MOTION_SECONDS
    || !Array.isArray(tracks) || !tracks.length || tracks.length > MOTION_BONES.length + 2) {
    throw new Error('动作片段时长或骨骼轨道无效。');
  }
  const seen = new Set();
  let keyCount = 0;
  for (const track of tracks) {
    const { bone, times, values, step } = track ?? {};
    const dimensions = bone === 'lift' ? 1 : bone === 'rootPos' ? 3 : 4;
    if (seen.has(bone) || (bone !== 'lift' && bone !== 'rootPos' && !MOTION_BONES.includes(bone)) || typeof step !== 'boolean'
      || !Array.isArray(times) || !Array.isArray(values) || !times.length || values.length !== times.length * dimensions) {
      throw new Error('动作骨骼轨道格式无效。');
    }
    seen.add(bone);
    keyCount += times.length;
    if (keyCount > MAX_MOTION_KEYS) throw new Error('这个动作的关键帧过多，请在导出时裁剪或降采样。');
    let prior = -1;
    for (const time of times) {
      if (!Number.isFinite(time) || time < 0 || time <= prior || time > duration + 0.0001) throw new Error('动作关键帧时间无效。');
      prior = time;
    }
    const maxAbs = bone === 'rootPos' ? 2.50001 : 1.00001;
    for (const value of values) {
      if (!Number.isFinite(value) || Math.abs(value) > maxAbs) throw new Error('动作关键帧数值无效。');
    }
    if (dimensions === 4) {
      for (let index = 0; index < values.length; index += 4) {
        if (Math.abs(Math.hypot(values[index], values[index + 1], values[index + 2], values[index + 3]) - 1) > 0.005) {
          throw new Error('动作包含无效的旋转关键帧。');
        }
      }
    }
  }
  if ([...seen].every((b) => b === 'lift' || b === 'rootPos')) throw new Error('片段没有可用于角色的骨骼旋转。');
}

export function validateSequence(input, knownMotion) {
  if (!Number.isInteger(input?.bpm) || input.bpm < 45 || input.bpm > 240 || typeof input.loop !== 'boolean'
    || !Array.isArray(input.steps) || !input.steps.length || input.steps.length > MAX_SEQUENCE_STEPS) {
    throw new Error('编舞需要 1 至 24 段，固定速度范围是 45–240 BPM。');
  }
  const steps = input.steps.map(({ motionId, beats, transition } = {}) => {
    if (typeof motionId !== 'string' || !knownMotion(motionId)) throw new Error('编舞包含已删除或无效的动作。');
    if (!Number.isInteger(beats) || beats < 1 || beats > 32 || !Number.isFinite(transition)
      || transition < 0 || transition > Math.min(4, beats / 2)) throw new Error('每段可设 1 至 32 拍，过渡最多 4 拍及当前段长的一半。');
    return { motionId, beats, transition };
  });
  return { bpm: input.bpm, loop: input.loop, steps };
}
