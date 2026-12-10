/**
 * ExtraActions — 12 high-craft multi-beat dance styles and lifelike expressive actions
 * utilizing clavicle elevation, multi-segment chest waves, axial arm twist, and finger poses.
 *
 * CALLING SPEC:
 *   EXTRA_PRESET_ACTIONS: readonly PresetActionMeta[]
 *   Side effects: None (pure pose math functions).
 */
import type { PresetActionMeta } from './presetActions';

function snapCurve(t: number): number {
  const x = ((t % 1) + 1) % 1;
  // Crisp anticipation -> fast hit -> smooth hold
  if (x < 0.14) return -0.12 * Math.sin((x / 0.14) * Math.PI);
  if (x < 0.42) {
    const u = (x - 0.14) / 0.28;
    return 1 - Math.pow(1 - u, 3);
  }
  return 1 - 0.08 * Math.sin(((x - 0.42) / 0.58) * Math.PI);
}

export const EXTRA_PRESET_ACTIONS: readonly PresetActionMeta[] = [
  // 4 new dance styles (also exposed in DanceLibrary / STREET_ACTIONS)
  {
    id: 'dance_waacking',
    label: '甩手舞 Waacking',
    category: 'dance',
    emotion: 'excited',
    pose: ({ p, bass }) => {
      const beat = p / (Math.PI * 2);
      const side = Math.floor(beat) % 2 === 0 ? 1 : -1;
      const hit = snapCurve(beat);
      const whip = Math.sin(p * 2);
      return {
        hipsYOffset: -0.025 + Math.abs(Math.sin(p)) * (0.03 + bass * 0.025),
        hipsX: side * 0.09 * hit,
        hipsRotY: -side * 0.22 * hit,
        spineRotY: side * 0.18 * hit,
        chestRotX: -0.1 * hit,
        chestRotZ: side * 0.14 * hit,
        headRotZ: -side * 0.16 * hit,
        leftShoulderZ: side > 0 ? 0.18 * hit : -0.04,
        rightShoulderZ: side < 0 ? -0.18 * hit : 0.04,
        leftArmX: side > 0 ? -1.45 * hit : -0.45 + whip * 0.45,
        leftArmY: side > 0 ? 0.4 * hit : -0.35,
        leftArmZ: side > 0 ? 1.95 * hit : 0.85 + Math.abs(whip) * 0.6,
        leftForearmX: side > 0 ? -0.25 : -1.25,
        leftWristZ: whip * 0.45,
        rightArmX: side < 0 ? -1.45 * hit : -0.45 - whip * 0.45,
        rightArmY: side < 0 ? -0.4 * hit : 0.35,
        rightArmZ: side < 0 ? -1.95 * hit : -0.85 - Math.abs(whip) * 0.6,
        rightForearmX: side < 0 ? -0.25 : -1.25,
        rightWristZ: -whip * 0.45,
        leftLegZ: side > 0 ? 0.16 : 0.04,
        rightLegZ: side < 0 ? -0.16 : -0.04,
        leftKneeX: side < 0 ? 0.32 * hit : 0.08,
        rightKneeX: side > 0 ? 0.32 * hit : 0.08,
        leftHandPose: side > 0 ? 'open' : 'point',
        rightHandPose: side < 0 ? 'open' : 'point',
      };
    },
  },
  {
    id: 'dance_house',
    label: 'House 律动脚法',
    category: 'dance',
    emotion: 'happy',
    pose: ({ p, bass }) => {
      const jack = Math.sin(p);
      const step = Math.sin(p * 0.5);
      const liftL = Math.max(0, Math.cos(p));
      const liftR = Math.max(0, -Math.cos(p));
      return {
        hipsYOffset: -0.045 - Math.abs(jack) * (0.03 + bass * 0.02),
        hipsX: step * 0.12,
        hipsRotY: step * 0.24,
        spineRotX: 0.14 + jack * 0.14,
        chestRotX: -jack * 0.16,
        chestRotY: -step * 0.18,
        headRotX: -0.08 - jack * 0.08,
        leftShoulderZ: jack * 0.08,
        rightShoulderZ: -jack * 0.08,
        leftArmX: -0.55 - step * 0.35,
        leftArmZ: 0.55 + Math.abs(step) * 0.35,
        leftForearmX: -0.95 + jack * 0.25,
        rightArmX: -0.55 + step * 0.35,
        rightArmZ: -0.55 - Math.abs(step) * 0.35,
        rightForearmX: -0.95 - jack * 0.25,
        leftLegX: -liftL * 0.42 + step * 0.2,
        leftLegZ: 0.1 + liftL * 0.12,
        leftKneeX: 0.22 + liftL * 0.55,
        rightLegX: -liftR * 0.42 - step * 0.2,
        rightLegZ: -0.1 - liftR * 0.12,
        rightKneeX: 0.22 + liftR * 0.55,
        leftAnkleX: -liftL * 0.28,
        rightAnkleX: -liftR * 0.28,
        leftHandPose: 'relaxed',
        rightHandPose: 'relaxed',
      };
    },
  },
  {
    id: 'dance_shuffle',
    label: '鬼步舞 Shuffle',
    category: 'dance',
    emotion: 'wink',
    pose: ({ p, bass }) => {
      const stride = Math.sin(p);
      const hop = Math.abs(Math.sin(p));
      const tuckL = Math.max(0, Math.cos(p));
      const tuckR = Math.max(0, -Math.cos(p));
      return {
        hipsYOffset: -0.03 + hop * (0.048 + bass * 0.025),
        hipsX: Math.sin(p * 0.5) * 0.11,
        hipsRotY: stride * 0.26,
        spineRotX: 0.1,
        chestRotY: -stride * 0.22,
        headRotZ: stride * 0.08,
        leftArmX: -stride * 0.65 - 0.2,
        leftArmZ: 0.38 + hop * 0.16,
        leftForearmX: -0.85 - Math.max(0, -stride) * 0.35,
        rightArmX: stride * 0.65 - 0.2,
        rightArmZ: -0.38 - hop * 0.16,
        rightForearmX: -0.85 - Math.max(0, stride) * 0.35,
        leftLegX: stride * 0.52 - tuckL * 0.2,
        leftKneeX: tuckL * 0.82 + 0.1,
        rightLegX: -stride * 0.52 - tuckR * 0.2,
        rightKneeX: tuckR * 0.82 + 0.1,
        leftAnkleX: tuckL * 0.25,
        rightAnkleX: tuckR * 0.25,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'dance_ballet_turn',
    label: '芭蕾优雅旋转',
    category: 'dance',
    emotion: 'happy',
    pose: ({ p }) => {
      const cycle = ((p / (Math.PI * 2)) % 4 + 4) % 4;
      const frac = cycle / 4;
      const smoothTurn = frac * frac * (3 - 2 * frac);
      const lift = Math.sin(frac * Math.PI);
      return {
        rootYaw: smoothTurn * Math.PI * 2,
        hipsYOffset: 0.045 * lift,
        spineRotX: -0.06 * lift,
        chestRotX: -0.08 * lift,
        headRotZ: 0.12 * lift,
        leftShoulderZ: 0.08 * lift,
        rightShoulderZ: -0.08 * lift,
        leftArmX: -0.95 - 0.55 * lift,
        leftArmZ: 0.75 + 0.7 * lift,
        leftForearmX: -0.85,
        leftWristZ: 0.24,
        rightArmX: -0.95 - 0.55 * lift,
        rightArmZ: -0.75 - 0.7 * lift,
        rightForearmX: -0.85,
        rightWristZ: -0.24,
        rightLegX: -0.58 * lift,
        rightLegZ: -0.32 * lift,
        rightKneeX: 1.15 * lift,
        rightAnkleX: 0.38 * lift,
        leftAnkleX: 0.22 * lift,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },

  // 8 new lifelike / expressive actions
  {
    id: 'hair_flip',
    label: '撩发甩头',
    category: 'cute',
    emotion: 'wink',
    pose: ({ p }) => {
      const sweep = Math.sin(p * 1.6);
      const lift = 0.5 + 0.5 * sweep;
      return {
        hipsX: -0.04 * lift,
        hipsRotZ: 0.08 * lift,
        chestRotZ: -0.1 * lift,
        chestRotY: -0.16 * sweep,
        headRotY: -0.3 * sweep,
        headRotZ: -0.22 * lift,
        headRotX: -0.1 * lift,
        rightShoulderZ: -0.12 * lift,
        rightArmX: -1.15 * lift - 0.2,
        rightArmY: 0.35 * lift,
        rightArmZ: -0.85 - 0.45 * lift,
        rightForearmX: -1.35 + 0.45 * sweep,
        rightWristZ: -0.3 * sweep,
        leftArmZ: 0.36,
        leftForearmX: -0.5,
        leftHandPose: 'relaxed',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'finger_gun',
    label: '双枪发射',
    category: 'cute',
    emotion: 'wink',
    pose: ({ p }) => {
      const recoil = Math.max(0, Math.sin(p * 3.4));
      return {
        hipsX: 0.06,
        hipsRotY: -0.22,
        hipsRotZ: -0.08,
        chestRotY: 0.16,
        headRotZ: 0.14,
        leftArmX: -1.18 - recoil * 0.18,
        leftArmZ: 0.28,
        leftForearmX: -0.25,
        rightArmX: -1.25 - recoil * 0.22,
        rightArmZ: -0.16,
        rightForearmX: -0.18,
        rightWristZ: -recoil * 0.25,
        leftHandPose: 'point',
        rightHandPose: 'point',
      };
    },
  },
  {
    id: 'cheer_pom',
    label: '元气啦啦操',
    category: 'sport',
    emotion: 'excited',
    pose: ({ p }) => {
      const highV = Math.sin(p * 2.8) >= 0 ? 1 : 0;
      const bounce = Math.abs(Math.sin(p * 2.8));
      return {
        hipsYOffset: bounce * 0.065,
        chestRotX: -0.08 * highV,
        leftShoulderZ: 0.14 * highV,
        rightShoulderZ: -0.14 * highV,
        leftArmX: highV ? -0.35 : -0.15,
        leftArmZ: highV ? 2.35 : 0.72,
        leftForearmX: highV ? -0.12 : -0.3,
        rightArmX: highV ? -0.35 : -0.15,
        rightArmZ: highV ? -2.35 : -0.72,
        rightForearmX: highV ? -0.12 : -0.3,
        leftLegZ: 0.16,
        rightLegZ: -0.16,
        leftKneeX: (1 - bounce) * 0.22,
        rightKneeX: (1 - bounce) * 0.22,
        leftHandPose: 'fist',
        rightHandPose: 'fist',
      };
    },
  },
  {
    id: 'headphone_vibe',
    label: '沉浸听歌点头',
    category: 'daily',
    emotion: 'happy',
    pose: ({ p, bass }) => {
      const nod = Math.sin(p * 2.4);
      return {
        hipsYOffset: -0.015 + Math.abs(nod) * (0.02 + bass * 0.02),
        hipsRotZ: Math.sin(p * 1.2) * 0.08,
        chestRotZ: -Math.sin(p * 1.2) * 0.09,
        headRotX: 0.12 + nod * 0.16,
        headRotZ: -0.12 + Math.sin(p * 1.2) * 0.08,
        rightArmX: -1.15,
        rightArmZ: -0.58,
        rightForearmX: -1.55,
        leftArmX: -0.35,
        leftArmZ: 0.45 + nod * 0.08,
        leftForearmX: -0.75,
        leftHandPose: 'rock',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'shy_fidget',
    label: '害羞戳手指',
    category: 'emotion',
    emotion: 'shy',
    pose: ({ p }) => {
      const tap = Math.sin(p * 4.5);
      return {
        hipsYOffset: -0.02,
        spineRotX: 0.08,
        headRotX: 0.16,
        headRotZ: 0.12 + Math.sin(p * 1.5) * 0.06,
        leftShoulderZ: 0.08,
        rightShoulderZ: -0.08,
        leftArmX: -0.68,
        leftArmY: -0.25,
        leftArmZ: 0.18,
        leftForearmX: -1.25 + tap * 0.08,
        rightArmX: -0.68,
        rightArmY: 0.25,
        rightArmZ: -0.18,
        rightForearmX: -1.25 - tap * 0.08,
        leftLegZ: 0.03,
        rightLegZ: -0.03,
        leftHandPose: 'point',
        rightHandPose: 'point',
      };
    },
  },
  {
    id: 'magic_twirl',
    label: '魔法变身转圈',
    category: 'special',
    emotion: 'excited',
    pose: ({ p }) => {
      const u = ((p / (Math.PI * 2)) % 2 + 2) % 2 / 2;
      const turn = u < 0.65 ? (u / 0.65) : 1;
      const finish = u >= 0.65 ? (u - 0.65) / 0.35 : 0;
      return {
        rootYaw: turn * Math.PI * 2,
        hipsYOffset: Math.sin(turn * Math.PI) * 0.08,
        chestRotX: -0.1 * finish,
        headRotZ: 0.14 * finish,
        leftArmX: -0.6 - 0.35 * finish,
        leftArmZ: 1.2 + 0.6 * finish,
        leftForearmX: -0.45,
        rightArmX: -1.25 * finish - 0.55 * (1 - finish),
        rightArmZ: -1.85 - 0.35 * finish,
        rightForearmX: -0.25,
        leftKneeX: Math.sin(turn * Math.PI) * 0.35,
        leftHandPose: 'open',
        rightHandPose: finish > 0.3 ? 'point' : 'open',
      };
    },
  },
  {
    id: 'camera_pose',
    label: '镜头三连拍',
    category: 'special',
    emotion: 'wink',
    pose: ({ p }) => {
      const slot = Math.floor(((p / (Math.PI * 2)) % 3 + 3) % 3);
      if (slot === 0) {
        return {
          hipsX: -0.06, hipsRotZ: 0.1, headRotZ: -0.16,
          rightArmX: -1.05, rightArmZ: -0.65, rightForearmX: -1.35,
          leftArmZ: 0.55, leftForearmX: -0.85,
          leftHandPose: 'relaxed', rightHandPose: 'peace',
        };
      }
      if (slot === 1) {
        return {
          hipsX: 0.05, hipsRotZ: -0.08, chestRotX: -0.06, headRotZ: 0.14,
          leftArmX: -1.0, leftArmZ: 0.45, leftForearmX: -1.3,
          rightArmX: -1.0, rightArmZ: -0.45, rightForearmX: -1.3,
          leftHandPose: 'heart', rightHandPose: 'heart',
        };
      }
      return {
        hipsRotY: -0.24, chestRotY: 0.18, headRotZ: 0.1,
        leftArmX: -0.4, leftArmZ: 1.75, leftForearmX: -0.25,
        rightArmX: -0.8, rightArmZ: -0.4, rightForearmX: -1.05,
        leftHandPose: 'open', rightHandPose: 'point',
      };
    },
  },
  {
    id: 'stretch_yawn',
    label: '舒展伸懒腰',
    category: 'daily',
    emotion: 'sleepy',
    pose: ({ p }) => {
      const wave = 0.5 - 0.5 * Math.cos(p * 1.4);
      return {
        hipsYOffset: 0.03 * wave,
        spineRotX: -0.16 * wave,
        chestRotX: -0.14 * wave,
        headRotX: -0.22 * wave,
        leftShoulderZ: 0.18 * wave,
        rightShoulderZ: -0.18 * wave,
        leftArmX: -0.45 * wave,
        leftArmZ: 0.3 + 2.1 * wave,
        leftForearmX: -0.28,
        rightArmX: -0.45 * wave,
        rightArmZ: -0.3 - 2.1 * wave,
        rightForearmX: -0.28,
        leftHandPose: wave > 0.4 ? 'open' : 'relaxed',
        rightHandPose: wave > 0.4 ? 'open' : 'relaxed',
      };
    },
  },
];
