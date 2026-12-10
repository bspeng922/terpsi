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
export const PRESET_ACTION_IDS = [
  'wave', 'cheer', 'spin', 'think', 'knock_screen', 'pat_head', 'poke', 'drag_dangle', 'bow', 'jump',
  'dance_combo', 'dance_popping', 'dance_locking', 'dance_toprock', 'dance_running_man',
  'shy_cover', 'stretch', 'peek', 'nod', 'clap', 'salute', 'curtsy', 'welcome_open', 'farewell_wave',
  'beckon', 'high_five', 'handshake_ready', 'blow_kiss', 'pray_wish', 'shake_head', 'shrug', 'facepalm',
  'giggle_bounce', 'shock_recoil', 'pout_cross', 'victory_v', 'proud_chest', 'sigh_slump',
  'cat_paw', 'heart_hands', 'wing_flap', 'tilt_curious', 'tiptoe_spin', 'wink_pose', 'peekaboo',
  'bunny_hop', 'ear_wiggle', 'tail_sway', 'twirl_dip', 'idol_pose', 'rock_guitar', 'air_piano',
  'conductor', 'disco_point', 'kick_step', 'moon_glide', 'waltz_sway', 'hip_groove',
  'yawn_sleepy', 'read_book', 'typing_air', 'sip_tea', 'look_watch', 'check_around', 'nap_lean', 'organize_desk',
  'jog_place', 'jumping_jack', 'squat_bounce', 'yoga_tree', 'ballet_arabesque', 'swim_stroke', 'skip_rope',
  'boxing_jab', 'sword_draw', 'hero_land', 'float_zen', 'magic_cast', 'listen_ear', 'whisper_secret',
  'dab_pose', 'lean_rail', 'star_gaze', 'stumble_recover',
  'dance_waacking', 'dance_house', 'dance_shuffle', 'dance_ballet_turn',
  'hair_flip', 'finger_gun', 'cheer_pom', 'headphone_vibe', 'shy_fidget', 'magic_twirl', 'camera_pose', 'stretch_yawn',
  'hug_open', 'angry_stomp', 'cry_sob', 'defeat_slump', 'frustrated_shake', 'scared_tremble',
  'freaky_wiggle', 'swagger_strut', 'sing_idol', 'spin_turn', 'fold_arms', 'sit_relax',
  'make_call', 'play_mobile', 'play_gamepad', 'scratch_head', 'basketball_shot', 'dribble_ball',
  'front_kick', 'baseball_pitch', 'volleyball_spike', 'warm_up_stretch', 'surf_balance',
  'slash_combo', 'shoot_aim', 'lift_heavy', 'flee_sprint',
];
export const HAND_POSE_VALUES = [
  'relaxed', 'open', 'fist', 'peace', 'point', 'heart', 'cat_paw', 'wave', 'rock', 'pinch',
];
export const EMOTION_VALUES = [
  'neutral', 'happy', 'excited', 'shy', 'surprised', 'thinking', 'sleepy', 'wink',
];
export const POSE_JOINT_BOUNDS = {
  hipsYOffset: [-0.35, 0.35],
  hipsX: [-0.35, 0.35],
  hipsRotY: [-1.2, 1.2],
  hipsRotZ: [-0.5, 0.5],
  spineRotX: [-0.8, 0.9],
  spineRotY: [-0.9, 0.9],
  spineRotZ: [-0.6, 0.6],
  chestRotX: [-0.6, 0.7],
  chestRotY: [-0.7, 0.7],
  chestRotZ: [-0.5, 0.5],
  headRotX: [-0.7, 0.7],
  headRotY: [-1.1, 1.1],
  headRotZ: [-0.6, 0.6],
  leftShoulderZ: [-0.5, 0.6],
  rightShoulderZ: [-0.6, 0.5],
  leftArmX: [-2.8, 1.6],
  leftArmY: [-1.6, 1.6],
  leftArmZ: [-0.5, 2.9],
  leftForearmX: [-2.5, 0.2],
  leftForearmY: [-1.6, 1.6],
  rightArmX: [-2.8, 1.6],
  rightArmY: [-1.6, 1.6],
  rightArmZ: [-2.9, 0.5],
  rightForearmX: [-2.5, 0.2],
  rightForearmY: [-1.6, 1.6],
  leftWristZ: [-0.9, 0.9],
  rightWristZ: [-0.9, 0.9],
  leftLegX: [-1.6, 1.2],
  leftLegZ: [-0.2, 0.9],
  leftKneeX: [0, 2.2],
  rightLegX: [-1.6, 1.2],
  rightLegZ: [-0.9, 0.2],
  rightKneeX: [0, 2.2],
  leftAnkleX: [-0.8, 0.8],
  rightAnkleX: [-0.8, 0.8],
  rootYaw: [-Math.PI * 4, Math.PI * 4],
};
export const MAX_POSE_KEYFRAMES = 24;
export const MAX_AI_MOTION_SECONDS = 30;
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

const POSE_FIELD_TO_BONE = {
  hipsYOffset: 'hips', hipsX: 'hips', hipsRotY: 'hips', hipsRotZ: 'hips', rootYaw: 'hips',
  spineRotX: 'spine', spineRotY: 'spine', spineRotZ: 'spine',
  chestRotX: 'chest', chestRotY: 'chest', chestRotZ: 'chest',
  headRotX: 'head', headRotY: 'head', headRotZ: 'head',
  leftShoulderZ: 'leftShoulder', rightShoulderZ: 'rightShoulder',
  leftArmX: 'leftUpperArm', leftArmY: 'leftUpperArm', leftArmZ: 'leftUpperArm',
  leftForearmX: 'leftLowerArm', leftForearmY: 'leftLowerArm',
  rightArmX: 'rightUpperArm', rightArmY: 'rightUpperArm', rightArmZ: 'rightUpperArm',
  rightForearmX: 'rightLowerArm', rightForearmY: 'rightLowerArm',
  leftWristZ: 'leftHand', leftHandPose: 'leftHand',
  rightWristZ: 'rightHand', rightHandPose: 'rightHand',
  leftLegX: 'leftUpperLeg', leftLegZ: 'leftUpperLeg', leftKneeX: 'leftLowerLeg', leftAnkleX: 'leftFoot',
  rightLegX: 'rightUpperLeg', rightLegZ: 'rightUpperLeg', rightKneeX: 'rightLowerLeg', rightAnkleX: 'rightFoot',
};

export function validatePoseKeyframes(keyframes, duration) {
  if (!Number.isFinite(duration) || duration < 0.5 || duration > MAX_AI_MOTION_SECONDS
    || !Array.isArray(keyframes) || keyframes.length < 2 || keyframes.length > MAX_POSE_KEYFRAMES) {
    throw new Error('自定义动作需要 2 至 24 个关键帧，时长范围是 0.5–30 秒。');
  }
  let prior = -1;
  const sanitized = [];
  let hasPoseField = false;
  for (const frame of keyframes) {
    if (!frame || typeof frame !== 'object' || Array.isArray(frame)) {
      throw new Error('动作关键帧格式无效。');
    }
    const at = Number(frame.at);
    if (!Number.isFinite(at) || at < 0 || at > 1 || at <= prior) {
      throw new Error('动作关键帧时间点必须在 0 到 1 之间且严格递增。');
    }
    prior = at;
    const cleanFrame = { at };
    for (const [key, bounds] of Object.entries(POSE_JOINT_BOUNDS)) {
      if (frame[key] === undefined) continue;
      const val = Number(frame[key]);
      if (!Number.isFinite(val) || val < bounds[0] - 0.001 || val > bounds[1] + 0.001) {
        throw new Error(`动作关节 ${key} 角度超出安全范围。`);
      }
      cleanFrame[key] = Math.min(bounds[1], Math.max(bounds[0], val));
      hasPoseField = true;
    }
    if (frame.leftHandPose !== undefined) {
      if (!HAND_POSE_VALUES.includes(frame.leftHandPose)) throw new Error('左手手势无效。');
      cleanFrame.leftHandPose = frame.leftHandPose;
      hasPoseField = true;
    }
    if (frame.rightHandPose !== undefined) {
      if (!HAND_POSE_VALUES.includes(frame.rightHandPose)) throw new Error('右手手势无效。');
      cleanFrame.rightHandPose = frame.rightHandPose;
      hasPoseField = true;
    }
    if (frame.emotion !== undefined) {
      if (!EMOTION_VALUES.includes(frame.emotion)) throw new Error('表情标签无效。');
      cleanFrame.emotion = frame.emotion;
    }
    sanitized.push(cleanFrame);
  }
  if (!hasPoseField) throw new Error('自定义动作至少需要包含一个有效关节姿势。');
  return sanitized;
}

export function extractPoseKeyframeBones(keyframes) {
  const bones = new Set(['hips', 'spine']);
  for (const frame of keyframes) {
    for (const key of Object.keys(frame)) {
      const bone = POSE_FIELD_TO_BONE[key];
      if (bone) bones.add(bone);
    }
  }
  return MOTION_BONES.filter((bone) => bones.has(bone));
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
