/**
 * TripoActions — 27 curated expressive actions adapted from the docs/动作.txt
 * biped catalog into procedural multi-joint PoseTargets with hand poses.
 *
 * CALLING SPEC:
 *   TRIPO_PRESET_ACTIONS: readonly PresetActionMeta[]
 *   Side effects: None (pure pose math functions).
 */
import type { PresetActionMeta } from './presetActions';

const TAU = Math.PI * 2;

function cycleUnit(p: number, beats: number): number {
  return (((p / TAU) % beats) + beats) % beats / beats;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const TRIPO_PRESET_ACTIONS: readonly PresetActionMeta[] = [
  // 1. 问候礼仪 (Greeting)
  {
    id: 'hug_open',
    label: '温暖拥抱',
    category: 'greeting',
    emotion: 'happy',
    pose: ({ p }) => {
      const sway = Math.sin(p * 1.4);
      const wrap = 0.5 + 0.5 * Math.sin(p * 1.8);
      return {
        hipsYOffset: -0.02 + wrap * 0.025,
        hipsRotZ: sway * 0.05,
        spineRotX: 0.08 + wrap * 0.08,
        chestRotX: -0.06,
        headRotZ: 0.14 + sway * 0.06,
        headRotX: -0.04,
        leftShoulderZ: 0.08,
        rightShoulderZ: -0.08,
        leftArmX: -1.1 - wrap * 0.2,
        leftArmY: -0.22 * wrap,
        leftArmZ: 0.72 - wrap * 0.42,
        leftForearmX: -0.55 - wrap * 0.55,
        rightArmX: -1.1 - wrap * 0.2,
        rightArmY: 0.22 * wrap,
        rightArmZ: -0.72 + wrap * 0.42,
        rightForearmX: -0.55 - wrap * 0.55,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },

  // 2. 情绪反应 (Emotion)
  {
    id: 'angry_stomp',
    label: '气鼓鼓跺脚',
    category: 'emotion',
    emotion: 'surprised',
    pose: ({ p }) => {
      const stomp = Math.sin(p * 3.8);
      const liftL = Math.max(0, stomp);
      const liftR = Math.max(0, -stomp);
      return {
        hipsYOffset: -0.03 + Math.abs(stomp) * 0.035,
        hipsRotY: stomp * 0.12,
        spineRotX: 0.12,
        chestRotX: -0.08,
        headRotX: 0.12,
        headRotZ: Math.sin(p * 1.9) * 0.1,
        leftShoulderZ: 0.1,
        rightShoulderZ: -0.1,
        leftArmX: -0.25,
        leftArmZ: 0.65,
        leftForearmX: -1.35,
        rightArmX: -0.25,
        rightArmZ: -0.65,
        rightForearmX: -1.35,
        leftLegX: -liftL * 0.42,
        leftKneeX: 0.12 + liftL * 0.65,
        rightLegX: -liftR * 0.42,
        rightKneeX: 0.12 + liftR * 0.65,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'cry_sob',
    label: '委屈擦泪',
    category: 'emotion',
    emotion: 'shy',
    pose: ({ p }) => {
      const sob = Math.abs(Math.sin(p * 3.2));
      const wipe = Math.sin(p * 2.4);
      return {
        hipsYOffset: -0.05 - sob * 0.025,
        spineRotX: 0.2,
        chestRotX: 0.1,
        headRotX: 0.24 + sob * 0.08,
        headRotZ: Math.sin(p * 1.6) * 0.1,
        leftShoulderZ: -0.06,
        rightShoulderZ: 0.06,
        leftArmX: -1.12,
        leftArmY: -0.2,
        leftArmZ: 0.18,
        leftForearmX: -1.42 + wipe * 0.12,
        rightArmX: -1.12,
        rightArmY: 0.2,
        rightArmZ: -0.18,
        rightForearmX: -1.42 - wipe * 0.12,
        leftKneeX: 0.16,
        rightKneeX: 0.16,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'defeat_slump',
    label: '战败沮丧',
    category: 'emotion',
    emotion: 'sleepy',
    pose: ({ p }) => {
      const sigh = Math.sin(p * 1.4);
      return {
        hipsYOffset: -0.21,
        spineRotX: 0.34 + sigh * 0.04,
        chestRotX: 0.14,
        headRotX: 0.32 + sigh * 0.05,
        headRotZ: 0.08,
        leftArmX: -0.35,
        leftArmZ: 0.18,
        leftForearmX: -0.45,
        rightArmX: -0.35,
        rightArmZ: -0.18,
        rightForearmX: -0.45,
        leftLegX: -0.46,
        leftLegZ: 0.14,
        leftKneeX: 0.96,
        rightLegX: -0.46,
        rightLegZ: -0.14,
        rightKneeX: 0.96,
        leftHandPose: 'relaxed',
        rightHandPose: 'relaxed',
      };
    },
  },
  {
    id: 'frustrated_shake',
    label: '抓狂抱怨',
    category: 'emotion',
    emotion: 'surprised',
    pose: ({ p }) => {
      const shake = Math.sin(p * 5.2);
      const toss = Math.sin(p * 2.6);
      return {
        hipsYOffset: -0.03 + Math.abs(shake) * 0.02,
        hipsRotY: shake * 0.14,
        spineRotX: 0.08 - toss * 0.1,
        headRotX: -0.12,
        headRotY: shake * 0.24,
        headRotZ: shake * 0.12,
        leftArmX: -0.95 - toss * 0.35,
        leftArmZ: 0.68 + Math.abs(shake) * 0.3,
        leftForearmX: -1.15 + toss * 0.45,
        rightArmX: -0.95 + toss * 0.35,
        rightArmZ: -0.68 - Math.abs(shake) * 0.3,
        rightForearmX: -1.15 - toss * 0.45,
        leftKneeX: 0.14,
        rightKneeX: 0.14,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'scared_tremble',
    label: '害怕发抖',
    category: 'emotion',
    emotion: 'surprised',
    pose: ({ p }) => {
      const shiver = Math.sin(p * 9.5);
      return {
        hipsYOffset: -0.1,
        hipsX: shiver * 0.025,
        spineRotX: 0.16,
        chestRotX: 0.08,
        headRotX: 0.12,
        headRotY: Math.sin(p * 2.2) * 0.18,
        headRotZ: shiver * 0.06,
        leftShoulderZ: 0.12,
        rightShoulderZ: -0.12,
        leftArmX: -0.78,
        leftArmY: -0.35,
        leftArmZ: 0.08,
        leftForearmX: -1.45,
        rightArmX: -0.78,
        rightArmY: 0.35,
        rightArmZ: -0.08,
        rightForearmX: -1.45,
        leftLegX: -0.22,
        leftLegZ: 0.04,
        leftKneeX: 0.48,
        rightLegX: -0.22,
        rightLegZ: -0.04,
        rightKneeX: 0.48,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },

  // 3. 可爱撒娇 (Cute)
  {
    id: 'freaky_wiggle',
    label: '搞怪扭动',
    category: 'cute',
    emotion: 'wink',
    pose: ({ p }) => {
      const w = Math.sin(p * 3.0);
      const w2 = Math.cos(p * 6.0);
      return {
        hipsYOffset: -0.03 + Math.abs(w2) * 0.03,
        hipsX: w * 0.14,
        hipsRotZ: -w * 0.16,
        spineRotZ: w * 0.2,
        chestRotY: w2 * 0.2,
        headRotZ: -w * 0.28,
        headRotY: w2 * 0.22,
        leftArmX: -0.45 + w * 0.55,
        leftArmZ: 1.05 + w2 * 0.45,
        leftForearmX: -0.95 + w * 0.45,
        leftWristZ: w2 * 0.4,
        rightArmX: -0.45 - w * 0.55,
        rightArmZ: -1.05 + w2 * 0.45,
        rightForearmX: -0.95 - w * 0.45,
        rightWristZ: -w2 * 0.4,
        leftKneeX: 0.18 + Math.max(0, w) * 0.22,
        rightKneeX: 0.18 + Math.max(0, -w) * 0.22,
        leftHandPose: 'rock',
        rightHandPose: 'peace',
      };
    },
  },
  {
    id: 'swagger_strut',
    label: '大摇大摆',
    category: 'cute',
    emotion: 'wink',
    pose: ({ p }) => {
      const step = Math.sin(p * 2.2);
      const lift = Math.cos(p * 2.2);
      return {
        hipsYOffset: -0.02 + Math.abs(step) * 0.035,
        hipsX: step * 0.1,
        hipsRotY: step * 0.26,
        hipsRotZ: step * 0.1,
        spineRotX: -0.08,
        spineRotY: -step * 0.18,
        headRotX: -0.1,
        headRotZ: -step * 0.12,
        leftArmX: step * 0.48,
        leftArmZ: 0.42,
        leftForearmX: -0.35,
        rightArmX: -step * 0.48,
        rightArmZ: -0.42,
        rightForearmX: -0.35,
        leftLegX: -step * 0.44,
        leftKneeX: Math.max(0, lift) * 0.55 + 0.08,
        rightLegX: step * 0.44,
        rightKneeX: Math.max(0, -lift) * 0.55 + 0.08,
        leftHandPose: 'relaxed',
        rightHandPose: 'point',
      };
    },
  },

  // 4. 舞台律动 (Dance)
  {
    id: 'sing_idol',
    label: '深情献唱',
    category: 'dance',
    emotion: 'excited',
    pose: ({ p, mid }) => {
      const sway = Math.sin(p * 1.4);
      const pulse = Math.abs(Math.sin(p * 2.8));
      return {
        hipsYOffset: -0.015 + pulse * 0.025,
        hipsX: sway * 0.07,
        hipsRotZ: sway * 0.07,
        spineRotX: -0.05,
        chestRotX: -0.06 - mid * 0.08,
        chestRotY: sway * 0.15,
        headRotX: -0.06 + Math.sin(p * 2.1) * 0.07,
        headRotZ: -sway * 0.12,
        rightArmX: -1.05,
        rightArmY: 0.28,
        rightArmZ: -0.24,
        rightForearmX: -1.45,
        leftArmX: -0.58 - pulse * 0.25,
        leftArmZ: 0.72 + Math.max(0, sway) * 0.45,
        leftForearmX: -0.65 + pulse * 0.25,
        leftKneeX: 0.1,
        rightKneeX: 0.1,
        leftHandPose: 'open',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'spin_turn',
    label: '优雅转身',
    category: 'dance',
    emotion: 'happy',
    pose: ({ p }) => {
      const u = cycleUnit(p, 3);
      const turn = smoothstep(0.1, 0.82, u);
      const rise = Math.sin(Math.PI * smoothstep(0.05, 0.9, u));
      return {
        rootYaw: turn * TAU,
        hipsYOffset: 0.045 * rise,
        spineRotX: -0.06 * rise,
        headRotZ: 0.12 * rise,
        leftArmX: -0.35 * rise,
        leftArmZ: 0.48 + 0.85 * rise,
        leftForearmX: -0.55,
        rightArmX: -0.35 * rise,
        rightArmZ: -0.48 - 0.85 * rise,
        rightForearmX: -0.55,
        leftKneeX: 0.12 * rise,
        rightKneeX: 0.28 * rise,
        leftAnkleX: 0.22 * rise,
        rightAnkleX: 0.28 * rise,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },

  // 5. 日常陪伴 (Daily)
  {
    id: 'fold_arms',
    label: '双臂交叉',
    category: 'daily',
    emotion: 'thinking',
    pose: ({ p }) => ({
      hipsX: 0.04,
      hipsRotZ: 0.05,
      spineRotZ: -0.05,
      headRotZ: -0.08 + Math.sin(p * 1.2) * 0.04,
      headRotX: 0.06,
      leftArmX: -0.68,
      leftArmY: -0.52,
      leftArmZ: -0.06,
      leftForearmX: -1.42,
      rightArmX: -0.68,
      rightArmY: 0.52,
      rightArmZ: 0.06,
      rightForearmX: -1.42,
      leftLegZ: 0.06,
      rightLegZ: -0.06,
      leftHandPose: 'relaxed',
      rightHandPose: 'relaxed',
    }),
  },
  {
    id: 'sit_relax',
    label: '乖巧坐下',
    category: 'daily',
    emotion: 'happy',
    pose: ({ p }) => {
      const sway = Math.sin(p * 1.3);
      return {
        hipsYOffset: -0.24,
        spineRotX: 0.06,
        headRotZ: sway * 0.07,
        headRotY: sway * 0.12,
        leftArmX: -0.42,
        leftArmZ: 0.16,
        leftForearmX: -0.68,
        rightArmX: -0.42,
        rightArmZ: -0.16,
        rightForearmX: -0.68,
        leftLegX: -1.12,
        leftLegZ: 0.12,
        leftKneeX: 1.18,
        rightLegX: -1.12,
        rightLegZ: -0.12,
        rightKneeX: 1.18,
        leftHandPose: 'relaxed',
        rightHandPose: 'relaxed',
      };
    },
  },
  {
    id: 'make_call',
    label: '接打电话',
    category: 'daily',
    emotion: 'wink',
    pose: ({ p }) => {
      const nod = Math.sin(p * 3.0);
      return {
        hipsX: Math.sin(p * 1.1) * 0.05,
        hipsRotY: Math.sin(p * 1.1) * 0.1,
        spineRotZ: -0.05,
        headRotZ: -0.14,
        headRotX: 0.08 + nod * 0.08,
        rightShoulderZ: -0.08,
        rightArmX: -0.95,
        rightArmY: -0.25,
        rightArmZ: -0.58,
        rightForearmX: -1.75,
        leftArmZ: 0.34,
        leftForearmX: -0.5 + Math.sin(p * 2.2) * 0.2,
        leftHandPose: 'relaxed',
        rightHandPose: 'pinch',
      };
    },
  },
  {
    id: 'play_mobile',
    label: '低头玩手游',
    category: 'daily',
    emotion: 'happy',
    pose: ({ p }) => {
      const tap = Math.sin(p * 6.0);
      return {
        hipsYOffset: -0.02,
        spineRotX: 0.12,
        headRotX: 0.34,
        headRotZ: Math.sin(p * 1.5) * 0.05,
        leftArmX: -0.76,
        leftArmY: -0.25,
        leftArmZ: 0.12,
        leftForearmX: -1.18 + tap * 0.05,
        rightArmX: -0.76,
        rightArmY: 0.25,
        rightArmZ: -0.12,
        rightForearmX: -1.18 - tap * 0.05,
        leftHandPose: 'pinch',
        rightHandPose: 'pinch',
      };
    },
  },
  {
    id: 'play_gamepad',
    label: '畅玩电玩',
    category: 'daily',
    emotion: 'excited',
    pose: ({ p }) => {
      const lean = Math.sin(p * 3.2);
      const mash = Math.sin(p * 7.5);
      return {
        hipsYOffset: -0.05 + Math.abs(lean) * 0.025,
        hipsRotZ: lean * 0.08,
        spineRotX: 0.14,
        spineRotZ: lean * 0.14,
        headRotX: 0.14,
        headRotZ: lean * 0.12,
        leftArmX: -0.72 + lean * 0.1,
        leftArmY: -0.18,
        leftArmZ: 0.22,
        leftForearmX: -1.1 + mash * 0.08,
        rightArmX: -0.72 - lean * 0.1,
        rightArmY: 0.18,
        rightArmZ: -0.22,
        rightForearmX: -1.1 - mash * 0.08,
        leftKneeX: 0.22,
        rightKneeX: 0.22,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'scratch_head',
    label: '挠头犯愁',
    category: 'daily',
    emotion: 'thinking',
    pose: ({ p }) => {
      const rub = Math.sin(p * 4.5);
      return {
        hipsX: -0.04,
        spineRotZ: 0.06,
        headRotZ: 0.16,
        headRotX: 0.08,
        rightShoulderZ: -0.1,
        rightArmX: -1.25,
        rightArmY: 0.25,
        rightArmZ: -0.95,
        rightForearmX: -1.65 + rub * 0.15,
        leftArmZ: 0.34,
        leftForearmX: -0.45,
        leftHandPose: 'relaxed',
        rightHandPose: 'cat_paw',
      };
    },
  },

  // 6. 活力运动 (Sport)
  {
    id: 'basketball_shot',
    label: '跳起投篮',
    category: 'sport',
    emotion: 'excited',
    pose: ({ p }) => {
      const u = cycleUnit(p, 2);
      const load = smoothstep(0, 0.32, u) * (1 - smoothstep(0.32, 0.48, u));
      const jump = Math.sin(Math.PI * smoothstep(0.32, 0.85, u));
      const release = smoothstep(0.42, 0.72, u);
      return {
        hipsYOffset: -0.12 * load + 0.2 * jump,
        spineRotX: 0.18 * load - 0.1 * jump,
        headRotX: -0.18 * release,
        leftArmX: -1.0 * load - 1.55 * release,
        leftArmZ: 0.35 + 0.2 * release,
        leftForearmX: -1.2 * (1 - release * 0.75),
        rightArmX: -1.0 * load - 2.05 * release,
        rightArmZ: -0.25,
        rightForearmX: -1.35 * (1 - release * 0.85),
        rightWristZ: -0.45 * release,
        leftKneeX: 0.65 * load + 0.18 * jump,
        rightKneeX: 0.65 * load + 0.18 * jump,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'dribble_ball',
    label: '变向运球',
    category: 'sport',
    emotion: 'wink',
    pose: ({ p }) => {
      const cross = Math.sin(p * 2.2);
      const bounce = Math.abs(Math.sin(p * 4.4));
      return {
        hipsYOffset: -0.1 - bounce * 0.04,
        hipsX: cross * 0.12,
        hipsRotY: cross * 0.24,
        spineRotX: 0.24,
        chestRotY: -cross * 0.2,
        headRotX: -0.12,
        leftArmX: -0.68 - Math.max(0, cross) * 0.25,
        leftArmZ: 0.36 + Math.max(0, cross) * 0.25,
        leftForearmX: -0.65 - bounce * 0.35 * (cross > 0 ? 1 : 0.2),
        rightArmX: -0.68 - Math.max(0, -cross) * 0.25,
        rightArmZ: -0.36 - Math.max(0, -cross) * 0.25,
        rightForearmX: -0.65 - bounce * 0.35 * (cross < 0 ? 1 : 0.2),
        leftLegX: -0.28,
        leftLegZ: 0.14,
        leftKneeX: 0.52,
        rightLegX: -0.28,
        rightLegZ: -0.14,
        rightKneeX: 0.52,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'front_kick',
    label: '凌空前踢',
    category: 'sport',
    emotion: 'excited',
    pose: ({ p }) => {
      const u = cycleUnit(p, 2);
      const kick = Math.sin(Math.PI * smoothstep(0.18, 0.72, u));
      return {
        hipsYOffset: -0.02 + 0.05 * kick,
        hipsRotY: -0.28 * kick,
        spineRotX: -0.16 * kick,
        chestRotY: 0.2 * kick,
        leftArmX: -0.95,
        leftArmZ: 0.42,
        leftForearmX: -1.35,
        rightArmX: -0.85 + 0.3 * kick,
        rightArmZ: -0.52 - 0.35 * kick,
        rightForearmX: -1.25,
        rightLegX: -1.25 * kick,
        rightKneeX: 0.18 * kick + 0.1 * (1 - kick),
        rightAnkleX: 0.35 * kick,
        leftKneeX: 0.18,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'baseball_pitch',
    label: '棒球投球',
    category: 'sport',
    emotion: 'wink',
    pose: ({ p }) => {
      const u = cycleUnit(p, 2.5);
      const windup = smoothstep(0, 0.45, u) * (1 - smoothstep(0.45, 0.65, u));
      const throwPhase = smoothstep(0.48, 0.82, u);
      return {
        hipsYOffset: -0.06 * throwPhase,
        hipsRotY: 0.45 * windup - 0.55 * throwPhase,
        spineRotX: -0.12 * windup + 0.32 * throwPhase,
        chestRotY: 0.32 * windup - 0.48 * throwPhase,
        leftLegX: -0.95 * windup - 0.38 * throwPhase,
        leftKneeX: 1.3 * windup + 0.48 * throwPhase,
        rightLegX: 0.35 * throwPhase,
        rightArmX: -0.45 * windup - 1.55 * throwPhase,
        rightArmZ: -0.85 * windup - 0.35 * throwPhase,
        rightForearmX: -1.1 * windup - 0.25 * throwPhase,
        leftArmX: -0.85 * windup + 0.3 * throwPhase,
        leftArmZ: 0.55,
        leftForearmX: -0.95,
        leftHandPose: 'open',
        rightHandPose: throwPhase > 0.5 ? 'open' : 'fist',
      };
    },
  },
  {
    id: 'volleyball_spike',
    label: '排球扣杀',
    category: 'sport',
    emotion: 'excited',
    pose: ({ p }) => {
      const u = cycleUnit(p, 2);
      const crouch = smoothstep(0, 0.3, u) * (1 - smoothstep(0.3, 0.45, u));
      const air = Math.sin(Math.PI * smoothstep(0.3, 0.88, u));
      const swing = smoothstep(0.45, 0.78, u);
      return {
        hipsYOffset: -0.12 * crouch + 0.22 * air,
        spineRotX: 0.2 * crouch - 0.18 * air + 0.28 * swing,
        hipsRotY: 0.3 * (1 - swing) * air - 0.35 * swing,
        leftArmX: -0.95 * air,
        leftArmZ: 0.8 * air,
        rightArmX: -2.2 * (air * (1 - swing)) - 0.85 * swing,
        rightArmZ: -0.55,
        rightForearmX: -0.45 * (1 - swing) - 0.15 * swing,
        leftKneeX: 0.65 * crouch + 0.55 * air,
        rightKneeX: 0.65 * crouch + 0.55 * air,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'warm_up_stretch',
    label: '运动热身',
    category: 'sport',
    emotion: 'happy',
    pose: ({ p }) => {
      const twist = Math.sin(p * 2.0);
      const reach = Math.max(0, Math.sin(p * 2.0));
      return {
        hipsYOffset: -0.03 + Math.abs(twist) * 0.02,
        hipsRotY: twist * 0.22,
        spineRotY: twist * 0.28,
        chestRotZ: -twist * 0.16,
        headRotY: twist * 0.18,
        leftArmZ: 0.65 + reach * 1.65,
        leftForearmX: -0.35,
        rightArmZ: -0.65 - (1 - reach) * 1.65,
        rightForearmX: -0.35,
        leftLegZ: 0.14,
        rightLegZ: -0.14,
        leftKneeX: 0.14,
        rightKneeX: 0.14,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'surf_balance',
    label: '踏浪冲浪',
    category: 'sport',
    emotion: 'excited',
    pose: ({ p }) => {
      const carve = Math.sin(p * 1.8);
      return {
        hipsYOffset: -0.09 + Math.sin(p * 3.6) * 0.025,
        hipsRotY: 0.65,
        hipsRotZ: carve * 0.14,
        spineRotX: 0.12,
        spineRotZ: -carve * 0.12,
        chestRotY: -0.35,
        headRotY: -0.35,
        headRotZ: carve * 0.1,
        leftArmX: -0.25,
        leftArmZ: 1.35 + carve * 0.22,
        leftForearmX: -0.2,
        rightArmX: -0.25,
        rightArmZ: -1.35 + carve * 0.22,
        rightForearmX: -0.2,
        leftLegX: -0.22,
        leftLegZ: 0.22,
        leftKneeX: 0.45,
        rightLegX: 0.18,
        rightLegZ: -0.22,
        rightKneeX: 0.45,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },

  // 7. 趣味交互与特别动作 (Special)
  {
    id: 'slash_combo',
    label: '霸气挥砍',
    category: 'special',
    emotion: 'wink',
    pose: ({ p }) => {
      const u = cycleUnit(p, 2);
      const charge = smoothstep(0, 0.35, u) * (1 - smoothstep(0.35, 0.5, u));
      const strike = smoothstep(0.38, 0.72, u);
      return {
        hipsYOffset: -0.08 * strike,
        hipsRotY: 0.45 * charge - 0.55 * strike,
        spineRotX: -0.1 * charge + 0.24 * strike,
        chestRotY: 0.3 * charge - 0.45 * strike,
        rightArmX: -2.1 * charge - 0.65 * strike,
        rightArmZ: -0.6 * charge + 0.4 * strike,
        rightForearmX: -0.55 * charge - 0.2 * strike,
        leftArmX: -1.6 * charge - 0.55 * strike,
        leftArmZ: 0.25,
        leftForearmX: -0.65,
        leftLegX: -0.35 * strike,
        leftKneeX: 0.52 * strike,
        rightLegX: 0.28 * strike,
        rightKneeX: 0.2 * strike,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'shoot_aim',
    label: '瞄准射击',
    category: 'special',
    emotion: 'wink',
    pose: ({ p }) => {
      const recoil = Math.pow(Math.max(0, Math.sin(p * 3.0)), 6);
      return {
        hipsYOffset: -0.05,
        hipsRotY: 0.42,
        spineRotX: 0.06 - recoil * 0.08,
        chestRotY: -0.22,
        headRotY: -0.25,
        headRotZ: 0.08,
        rightArmX: -1.28 - recoil * 0.16,
        rightArmZ: -0.18,
        rightForearmX: -0.18,
        leftArmX: -1.18 - recoil * 0.12,
        leftArmY: -0.35,
        leftArmZ: 0.12,
        leftForearmX: -0.85,
        leftLegX: -0.2,
        leftKneeX: 0.32,
        rightLegX: 0.22,
        rightKneeX: 0.2,
        leftHandPose: 'open',
        rightHandPose: 'point',
      };
    },
  },
  {
    id: 'lift_heavy',
    label: '努力搬重物',
    category: 'special',
    emotion: 'surprised',
    pose: ({ p }) => {
      const u = cycleUnit(p, 3);
      const lift = smoothstep(0.25, 0.72, u);
      const tremble = Math.sin(p * 11) * 0.025 * lift;
      return {
        hipsYOffset: -0.18 * (1 - lift) - 0.04 * lift,
        spineRotX: 0.34 * (1 - lift) - 0.08 * lift,
        headRotX: 0.14 * (1 - lift) - 0.06 * lift,
        leftArmX: -0.95 - 0.25 * lift + tremble,
        leftArmZ: 0.22,
        leftForearmX: -0.55 - 0.85 * lift,
        rightArmX: -0.95 - 0.25 * lift - tremble,
        rightArmZ: -0.22,
        rightForearmX: -0.55 - 0.85 * lift,
        leftLegX: -0.45 * (1 - lift) - 0.12 * lift,
        leftLegZ: 0.14,
        leftKneeX: 0.82 * (1 - lift) + 0.26 * lift,
        rightLegX: -0.45 * (1 - lift) - 0.12 * lift,
        rightLegZ: -0.14,
        rightKneeX: 0.82 * (1 - lift) + 0.26 * lift,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'flee_sprint',
    label: '慌张逃跑',
    category: 'special',
    emotion: 'surprised',
    pose: ({ p }) => {
      const stride = Math.sin(p * 5.2);
      const lift = Math.cos(p * 5.2);
      return {
        hipsYOffset: -0.04 + Math.abs(stride) * 0.07,
        spineRotX: 0.28,
        hipsRotY: stride * 0.16,
        headRotX: -0.12,
        headRotY: Math.sin(p * 2.6) * 0.45,
        leftArmX: -0.8 + stride * 0.85,
        leftArmZ: 0.65,
        leftForearmX: -1.15,
        rightArmX: -0.8 - stride * 0.85,
        rightArmZ: -0.65,
        rightForearmX: -1.15,
        leftLegX: -stride * 0.68,
        leftKneeX: 0.2 + Math.max(0, lift) * 0.88,
        rightLegX: stride * 0.68,
        rightKneeX: 0.2 + Math.max(0, -lift) * 0.88,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },
];
