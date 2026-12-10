/**
 * PresetActions — Catalog and pose functions for 70+ interactive 3D preset actions.
 *
 * CALLING SPEC:
 *   PRESET_ACTIONS: readonly PresetActionMeta[] (>= 66 distinct actions)
 *   ACTION_POSES: Record<Exclude<ActionType, 'none'>, PoseFunction>
 *   ACTION_CATEGORIES: readonly { id: ActionCategory | 'all'; label: string }[]
 *   Side effects: None (pure pose math functions).
 */
import type { ActionType, EmotionType } from '../types/terpsi';
import { EXTRA_PRESET_ACTIONS } from './extraActions';
import type { HandPoseId } from './handPoses';
import { TRIPO_PRESET_ACTIONS } from './tripoActions';

export interface PoseTargets {
  hipsYOffset: number;
  hipsX: number;
  hipsRotY: number;
  hipsRotZ: number;
  spineRotX: number;
  spineRotY: number;
  spineRotZ: number;
  chestRotX?: number;
  chestRotY?: number;
  chestRotZ?: number;
  headRotX: number;
  headRotY: number;
  headRotZ: number;
  leftShoulderZ?: number;
  rightShoulderZ?: number;
  leftArmX: number;
  leftArmY?: number;
  leftArmZ: number;
  leftForearmX: number;
  leftForearmY?: number;
  rightArmX: number;
  rightArmY?: number;
  rightArmZ: number;
  rightForearmX: number;
  rightForearmY?: number;
  leftLegX: number;
  leftLegZ: number;
  leftKneeX: number;
  rightLegX: number;
  rightLegZ: number;
  rightKneeX: number;
  leftWristZ?: number;
  rightWristZ?: number;
  leftAnkleX?: number;
  rightAnkleX?: number;
  leftHandPose?: HandPoseId;
  rightHandPose?: HandPoseId;
  rootYaw?: number;
  spinRoot: boolean;
}

export interface PoseContext {
  p: number;
  half: number;
  bass: number;
  mid: number;
  high: number;
  energy: number;
  lookX: number;
  lookY: number;
}

export type PosePartial = Partial<PoseTargets>;
export type PoseFunction = (context: PoseContext) => PosePartial;

const COMBO_POSES = [
  { hipsX: -0.09, leftLegZ: 0.28, rightKneeX: 0.32, leftArmZ: 1.45, rightForearmX: -1.15, headRotZ: -0.1 },
  { hipsX: -0.11, leftLegZ: 0.22, rightKneeX: 0.14, leftArmZ: 1.8, rightArmX: -0.65, leftWristZ: -0.24 },
  { hipsX: 0.09, rightLegZ: -0.28, leftKneeX: 0.32, rightArmZ: -1.45, leftForearmX: -1.15, headRotZ: 0.1 },
  { hipsX: 0.11, rightLegZ: -0.22, leftKneeX: 0.14, rightArmZ: -1.8, leftArmX: -0.65, rightWristZ: 0.24 },
  { rootYaw: 0, hipsYOffset: -0.04, leftArmX: -0.9, rightArmX: -0.9, leftForearmX: -1.05, rightForearmX: -1.05 },
  { rootYaw: Math.PI * 0.8, hipsYOffset: 0.045, rightKneeX: 0.32, rightAnkleX: -0.22, leftArmZ: 0.8, rightArmZ: -0.6 },
  { rootYaw: Math.PI * 1.55, hipsYOffset: 0.06, leftKneeX: 0.3, leftAnkleX: -0.22, leftArmZ: 1.9, rightArmZ: -1.9 },
  { rootYaw: Math.PI * 2, hipsYOffset: 0.01, leftArmZ: 2.35, rightArmZ: -1.15, rightForearmX: -0.95, headRotZ: 0.14 },
] satisfies PosePartial[];

export const danceComboPose: PoseFunction = ({ p, bass }) => {
  const beat = ((p / (Math.PI * 2)) % 8 + 8) % 8;
  const index = Math.floor(beat);
  const from: PosePartial = COMBO_POSES[index];
  const to: PosePartial = COMBO_POSES[(index + 1) % COMBO_POSES.length];
  const fraction = beat - index;
  const blend = fraction * fraction * (3 - 2 * fraction);
  const defaults: PosePartial = { leftArmZ: 0.28, rightArmZ: -0.28, leftForearmX: -0.22, rightForearmX: -0.22 };
  const pose: PosePartial = {};
  type Joint = Exclude<keyof PoseTargets, 'spinRoot' | 'rootYaw' | 'leftHandPose' | 'rightHandPose'>;
  const joints = new Set([...Object.keys(from), ...Object.keys(to)]);
  joints.delete('rootYaw');
  joints.delete('leftHandPose');
  joints.delete('rightHandPose');
  for (const joint of joints as Set<Joint>) {
    const start = from[joint] ?? defaults[joint] ?? 0;
    const end = to[joint] ?? defaults[joint] ?? 0;
    pose[joint] = start + (end - start) * blend;
  }
  const startYaw = from.rootYaw ?? 0;
  const endYaw = to.rootYaw ?? (index === 7 ? Math.PI * 2 : 0);
  pose.rootYaw = startYaw + (endYaw - startYaw) * fraction;
  pose.hipsYOffset = (pose.hipsYOffset ?? 0) + Math.sin(fraction * Math.PI) * (0.018 + bass * 0.025);
  return pose;
};
export type ActionCategory = 'greeting' | 'emotion' | 'cute' | 'dance' | 'daily' | 'sport' | 'special';

export interface PresetActionMeta {
  id: Exclude<ActionType, 'none'>;
  label: string;
  category: ActionCategory;
  emotion: EmotionType;
  pose: PoseFunction;
}

export const ACTION_CATEGORIES: ReadonlyArray<{ id: ActionCategory | 'all'; label: string }> = [
  { id: 'all', label: '全部动作' },
  { id: 'greeting', label: '问候礼仪' },
  { id: 'emotion', label: '情绪反应' },
  { id: 'cute', label: '可爱撒娇' },
  { id: 'dance', label: '舞台律动' },
  { id: 'daily', label: '日常陪伴' },
  { id: 'sport', label: '活力运动' },
  { id: 'special', label: '趣味交互' },
];

export const PRESET_ACTIONS: readonly PresetActionMeta[] = [
  // 1. 问候礼仪 (10)
  {
    id: 'wave', label: '挥手致意', category: 'greeting', emotion: 'happy',
    pose: ({ p }) => ({ headRotZ: 0.1, rightArmZ: -2.0 + Math.sin(p * 3.8) * 0.19, rightForearmX: -0.45, rightWristZ: Math.sin(p * 3.8) * 0.34, leftArmZ: 0.28 }),
  },
  {
    id: 'bow', label: '优雅鞠躬', category: 'greeting', emotion: 'happy',
    pose: () => ({ hipsYOffset: -0.05, spineRotX: 0.42, headRotX: 0.22, leftArmX: -0.35, leftArmZ: 0.34, leftForearmX: -0.65, rightArmX: -0.35, rightArmZ: -0.34, rightForearmX: -0.65, leftKneeX: 0.14, rightKneeX: 0.14 }),
  },
  {
    id: 'salute', label: '元气敬礼', category: 'greeting', emotion: 'wink',
    pose: () => ({ spineRotX: -0.05, headRotZ: 0.04, rightArmX: -1.25, rightArmZ: -0.58, rightForearmX: -1.55, leftArmZ: 0.16, leftForearmX: -0.1 }),
  },
  {
    id: 'curtsy', label: '提裙屈膝礼', category: 'greeting', emotion: 'happy',
    pose: ({ p }) => ({ hipsYOffset: -0.09, spineRotX: 0.16, headRotZ: 0.08, leftArmZ: 0.68, rightArmZ: -0.68, leftForearmX: -0.45, rightForearmX: -0.45, leftLegX: 0.26, leftKneeX: 0.48, rightLegX: -0.15, rightKneeX: 0.24, hipsRotY: Math.sin(p) * 0.05 }),
  },
  {
    id: 'welcome_open', label: '双臂迎宾', category: 'greeting', emotion: 'excited',
    pose: ({ p }) => ({ hipsYOffset: Math.sin(p * 2) * 0.02, spineRotX: -0.08, leftArmX: -0.55, leftArmZ: 1.35, rightArmX: -0.55, rightArmZ: -1.35, leftForearmX: -0.25, rightForearmX: -0.25 }),
  },
  {
    id: 'farewell_wave', label: '双手告别', category: 'greeting', emotion: 'shy',
    pose: ({ p }) => ({ headRotZ: -0.12, leftArmZ: 1.9 + Math.sin(p * 4) * 0.28, rightArmZ: -1.9 - Math.sin(p * 4) * 0.28, leftForearmX: -0.3, rightForearmX: -0.3 }),
  },
  {
    id: 'beckon', label: '招手过来', category: 'greeting', emotion: 'wink',
    pose: ({ p }) => ({ headRotZ: 0.12, rightArmX: -1.05, rightArmZ: -0.35, rightForearmX: -0.7 - Math.abs(Math.sin(p * 4.2)) * 0.7, leftArmZ: 0.26 }),
  },
  {
    id: 'high_five', label: '击掌互动', category: 'greeting', emotion: 'excited',
    pose: ({ p }) => ({ hipsYOffset: Math.abs(Math.sin(p * 2)) * 0.06, spineRotX: -0.06, rightArmX: -1.45, rightArmZ: -0.22, rightForearmX: -0.2, leftArmZ: 0.42 }),
  },
  {
    id: 'handshake_ready', label: '友好握手', category: 'greeting', emotion: 'happy',
    pose: ({ p }) => ({ spineRotX: 0.08, rightArmX: -0.82 + Math.sin(p * 3) * 0.08, rightArmZ: -0.15, rightForearmX: -0.55, leftArmZ: 0.24 }),
  },
  {
    id: 'blow_kiss', label: '飞吻致意', category: 'greeting', emotion: 'wink',
    pose: ({ p }) => ({ headRotZ: 0.14, headRotX: -0.08, rightArmX: -1.15 - Math.sin(p * 2.2) * 0.25, rightArmZ: -0.35 - Math.max(0, Math.sin(p * 2.2)) * 0.65, rightForearmX: -0.9 + Math.max(0, Math.sin(p * 2.2)) * 0.65, leftArmZ: 0.36 }),
  },

  // 2. 情绪反应 (11)
  {
    id: 'cheer', label: '高举欢呼', category: 'emotion', emotion: 'excited',
    pose: ({ p }) => ({ hipsYOffset: Math.abs(Math.sin(p * 2.5)) * 0.1, leftArmZ: 2.4 + Math.sin(p * 3.2) * 0.18, rightArmZ: -2.4 - Math.sin(p * 3.2) * 0.18, leftForearmX: -0.22, rightForearmX: -0.22, spineRotX: -0.08 }),
  },
  {
    id: 'shy_cover', label: '害羞捂脸', category: 'emotion', emotion: 'shy',
    pose: ({ p }) => ({ hipsYOffset: -0.03, hipsRotY: Math.sin(p * 1.4) * 0.12, spineRotX: 0.08, headRotX: 0.12, headRotZ: 0.16, leftArmX: -1.15, leftArmZ: 0.24, leftForearmX: -1.45, rightArmX: -1.15, rightArmZ: -0.24, rightForearmX: -1.45, leftLegZ: 0.08, rightLegZ: -0.08 }),
  },
  {
    id: 'clap', label: '鼓掌喝彩', category: 'emotion', emotion: 'excited',
    pose: ({ p }) => {
      const c = Math.abs(Math.sin(p * 4.6));
      return { hipsYOffset: c * 0.04, spineRotX: -0.04, headRotZ: Math.sin(p * 2.3) * 0.08, leftArmX: -0.78, leftArmZ: 0.12 + c * 0.26, leftForearmX: -0.95, rightArmX: -0.78, rightArmZ: -0.12 - c * 0.26, rightForearmX: -0.95 };
    },
  },
  {
    id: 'nod', label: '乖巧点头', category: 'emotion', emotion: 'happy',
    pose: ({ p }) => ({ headRotX: 0.16 + Math.sin(p * 4.2) * 0.18, spineRotX: 0.04, leftArmZ: 0.28, rightArmZ: -0.28, leftForearmX: -0.45, rightForearmX: -0.45 }),
  },
  {
    id: 'shake_head', label: '摇头摆手', category: 'emotion', emotion: 'surprised',
    pose: ({ p }) => ({ headRotY: Math.sin(p * 5) * 0.34, rightArmX: -0.9, rightArmZ: -0.45, rightForearmX: -0.5 + Math.sin(p * 5) * 0.2, leftArmZ: 0.3 }),
  },
  {
    id: 'shrug', label: '无奈耸肩', category: 'emotion', emotion: 'thinking',
    pose: () => ({ headRotZ: -0.18, leftArmZ: 0.85, rightArmZ: -0.85, leftArmX: -0.4, rightArmX: -0.4, leftForearmX: -1.1, rightForearmX: -1.1 }),
  },
  {
    id: 'facepalm', label: '扶额叹气', category: 'emotion', emotion: 'sleepy',
    pose: () => ({ spineRotX: 0.14, headRotX: 0.25, headRotZ: -0.1, rightArmX: -1.35, rightArmZ: -0.22, rightForearmX: -1.55, leftArmZ: 0.2 }),
  },
  {
    id: 'giggle_bounce', label: '掩嘴偷笑', category: 'emotion', emotion: 'happy',
    pose: ({ p }) => ({ hipsYOffset: Math.abs(Math.sin(p * 4)) * 0.035, headRotZ: 0.14, rightArmX: -1.18, rightArmZ: -0.25, rightForearmX: -1.4, leftArmZ: 0.38 }),
  },
  {
    id: 'shock_recoil', label: '惊吓后仰', category: 'emotion', emotion: 'surprised',
    pose: ({ p }) => ({ hipsYOffset: -0.04, spineRotX: -0.22, headRotX: -0.14, leftArmX: -0.75, leftArmZ: 1.15, rightArmX: -0.75, rightArmZ: -1.15, leftKneeX: 0.24, rightKneeX: 0.24, hipsRotZ: Math.sin(p * 6) * 0.04 }),
  },
  {
    id: 'pout_cross', label: '叉腰气鼓鼓', category: 'emotion', emotion: 'shy',
    pose: () => ({ spineRotX: -0.05, headRotZ: -0.14, headRotY: 0.18, leftArmZ: 0.72, rightArmZ: -0.72, leftForearmX: -1.35, rightForearmX: -1.35 }),
  },
  {
    id: 'victory_v', label: '胜利比耶', category: 'emotion', emotion: 'excited',
    pose: () => ({ headRotZ: 0.15, hipsRotZ: -0.06, rightArmX: -1.25, rightArmZ: -0.72, rightForearmX: -0.75, leftArmZ: 0.65, leftForearmX: -1.25 }),
  },

  // 3. 可爱撒娇 (11)
  {
    id: 'pat_head', label: '乖巧蹭头', category: 'cute', emotion: 'shy',
    pose: ({ p }) => ({ hipsYOffset: -0.045, spineRotX: 0.08, headRotX: 0.12, headRotZ: 0.14 * Math.sin(p * 1.6), leftArmZ: 0.55, rightArmZ: -0.55, leftForearmX: -0.8, rightForearmX: -0.8 }),
  },
  {
    id: 'poke', label: '轻戳弹跳', category: 'cute', emotion: 'happy',
    pose: ({ p }) => ({ hipsYOffset: Math.abs(Math.sin(p * 2.6)) * 0.065, hipsRotY: Math.sin(p * 2.6) * 0.22, leftArmZ: 0.85, rightArmZ: -0.85 }),
  },
  {
    id: 'peek', label: '探头张望', category: 'cute', emotion: 'wink',
    pose: ({ p }) => ({ hipsX: 0.12, hipsRotZ: 0.1, spineRotZ: 0.14, headRotZ: -0.22, headRotY: Math.sin(p * 1.8) * 0.28, rightArmX: -1.1, rightArmZ: -0.38, rightForearmX: -1.25, leftArmZ: 0.45 }),
  },
  {
    id: 'cat_paw', label: '猫爪招财', category: 'cute', emotion: 'happy',
    pose: ({ p }) => ({ hipsYOffset: Math.abs(Math.sin(p * 2.8)) * 0.04, headRotZ: 0.16, leftArmX: -0.95, leftArmZ: 0.45, leftForearmX: -1.35 + Math.sin(p * 4) * 0.22, rightArmX: -0.95, rightArmZ: -0.45, rightForearmX: -1.35 - Math.sin(p * 4) * 0.22 }),
  },
  {
    id: 'heart_hands', label: '头顶比心', category: 'cute', emotion: 'shy',
    pose: () => ({ headRotZ: 0.08, leftArmZ: 2.35, rightArmZ: -2.35, leftForearmX: -1.25, rightForearmX: -1.25 }),
  },
  {
    id: 'wing_flap', label: '扑棱小翅膀', category: 'cute', emotion: 'excited',
    pose: ({ p }) => {
      const flap = Math.sin(p * 5.2) * 0.55;
      return { hipsYOffset: Math.abs(flap) * 0.08, leftArmZ: 1.2 + flap, rightArmZ: -1.2 - flap, leftForearmX: -0.35, rightForearmX: -0.35 };
    },
  },
  {
    id: 'tilt_curious', label: '歪头疑惑', category: 'cute', emotion: 'thinking',
    pose: ({ p }) => ({ headRotZ: 0.28 + Math.sin(p * 1.5) * 0.05, spineRotZ: 0.06, leftArmZ: 0.32, rightArmZ: -0.38, rightForearmX: -0.85 }),
  },
  {
    id: 'tiptoe_spin', label: '踮脚小晃悠', category: 'cute', emotion: 'happy',
    pose: ({ p }) => ({ hipsYOffset: 0.06, hipsRotY: Math.sin(p * 2.4) * 0.45, leftArmZ: 0.9, rightArmZ: -0.9, leftKneeX: 0.08, rightKneeX: 0.08 }),
  },
  {
    id: 'wink_pose', label: '眨眼比心', category: 'cute', emotion: 'wink',
    pose: () => ({ hipsRotZ: 0.07, headRotZ: -0.14, rightArmX: -1.2, rightArmZ: -0.6, rightForearmX: -0.95, leftArmZ: 0.58, leftForearmX: -1.1 }),
  },
  {
    id: 'peekaboo', label: '躲猫猫遮眼', category: 'cute', emotion: 'surprised',
    pose: ({ p }) => {
      const open = Math.max(0, Math.sin(p * 2.2));
      return { leftArmX: -1.25, leftArmZ: 0.28 + open * 0.9, leftForearmX: -1.35 + open * 0.8, rightArmX: -1.25, rightArmZ: -0.28 - open * 0.9, rightForearmX: -1.35 + open * 0.8 };
    },
  },
  {
    id: 'bunny_hop', label: '兔耳蹦跳', category: 'cute', emotion: 'excited',
    pose: ({ p }) => {
      const hop = Math.abs(Math.sin(p * 3.4));
      return { hipsYOffset: hop * 0.14 - 0.02, leftArmX: -1.1, leftArmZ: 0.35, leftForearmX: -0.85, rightArmX: -1.1, rightArmZ: -0.35, rightForearmX: -0.85, leftKneeX: (1 - hop) * 0.35, rightKneeX: (1 - hop) * 0.35 };
    },
  },

  // 4. 舞台律动 (10)
  {
    id: 'spin', label: '缪斯回旋', category: 'dance', emotion: 'wink',
    pose: () => ({ hipsYOffset: 0.05, leftArmZ: 1.55, rightArmZ: -1.55, leftForearmX: -0.1, rightForearmX: -0.1, spinRoot: true }),
  },
  {
    id: 'dance_combo', label: '八拍舞台组合', category: 'dance', emotion: 'excited',
    pose: danceComboPose,
  },
  {
    id: 'dance_popping', label: 'Popping · 震感', category: 'dance', emotion: 'excited',
    pose: ({ p }) => {
      const hit = Math.pow(Math.max(0, Math.cos(p * 2)), 9);
      const side = Math.sin(p * 0.25);
      return { hipsX: side * 0.08, hipsYOffset: -0.025 - hit * 0.027, spineRotX: 0.08 - hit * 0.28,
        spineRotY: side * 0.27, headRotZ: side * 0.14, leftArmX: -0.58 - hit * 0.35,
        rightArmX: -0.58 - hit * 0.35, leftArmZ: 0.8 + side * 0.35, rightArmZ: -0.8 + side * 0.35,
        leftForearmX: -1.12 + side * 0.34 - hit * 0.49, rightForearmX: -1.12 - side * 0.34 - hit * 0.49,
        leftWristZ: -hit * 0.38, rightWristZ: hit * 0.38, leftKneeX: 0.2 + hit * 0.15, rightKneeX: 0.2 + hit * 0.15 };
    },
  },
  {
    id: 'dance_locking', label: 'Locking · 锁舞', category: 'dance', emotion: 'happy',
    pose: ({ p }) => {
      const side = Math.cos(p * 0.5);
      const lock = Math.pow(Math.max(0, Math.cos(p)), 5);
      return { hipsX: side * 0.09, hipsYOffset: -0.01 - lock * 0.055, spineRotZ: side * 0.18, headRotY: side * 0.25,
        leftArmX: -0.25 - Math.max(0, side) * 1.05, rightArmX: -0.25 - Math.max(0, -side) * 1.05,
        leftArmZ: 0.85 + side * 0.36, rightArmZ: -0.85 + side * 0.36,
        leftForearmX: -0.65 + side * 0.48 - lock * 0.6, rightForearmX: -0.65 - side * 0.48 - lock * 0.6,
        leftWristZ: Math.sin(p * 2) * 0.45, rightWristZ: -Math.sin(p * 2) * 0.45,
        leftKneeX: 0.17 + lock * 0.24, rightKneeX: 0.17 + lock * 0.24 };
    },
  },
  {
    id: 'dance_toprock', label: 'Toprock · 交叉步', category: 'dance', emotion: 'excited',
    pose: ({ p }) => {
      const step = Math.sin(p * 0.5);
      const left = Math.max(0, step);
      const right = Math.max(0, -step);
      return { hipsX: step * -0.10, hipsYOffset: -0.045 + Math.abs(step) * 0.066,
        hipsRotY: step * 0.29, spineRotY: -step * 0.55, leftLegX: -left * 0.63, rightLegX: -right * 0.63,
        leftLegZ: 0.04 + (1 - left) * 0.14, rightLegZ: -0.04 - (1 - right) * 0.14,
        leftKneeX: 0.1 + right * 0.38, rightKneeX: 0.1 + left * 0.38,
        leftArmX: -0.65 + step * 0.34, rightArmX: -0.65 - step * 0.34,
        leftArmZ: 0.72 + step * 0.55, rightArmZ: -0.72 + step * 0.55,
        leftForearmX: -0.9 + step * 0.45, rightForearmX: -0.9 - step * 0.45 };
    },
  },
  {
    id: 'dance_running_man', label: 'Running Man · 奔跑步', category: 'dance', emotion: 'excited',
    pose: ({ p }) => {
      const step = Math.sin(p * 0.5);
      const lift = Math.cos(p * 0.5);
      return { hipsYOffset: -0.022 + lift * lift * 0.055, spineRotX: 0.16, hipsRotY: step * 0.14,
        leftLegX: -step * 0.77, rightLegX: step * 0.77, leftKneeX: 0.24 + Math.max(0, step) * 0.75,
        rightKneeX: 0.24 + Math.max(0, -step) * 0.75, leftArmX: step * 0.62 - 0.29, rightArmX: -step * 0.62 - 0.29,
        leftArmZ: 0.33, rightArmZ: -0.33, leftForearmX: -0.95 + step * 0.24, rightForearmX: -0.95 - step * 0.24 };
    },
  },
  {
    id: 'jump', label: '开心跳跃', category: 'dance', emotion: 'excited',
    pose: ({ p }) => {
      const arc = Math.abs(Math.sin(p * 2.4));
      return { hipsYOffset: arc * 0.24 - 0.03, spineRotX: -0.08 * arc, headRotX: -0.1, leftArmZ: 2.35 - arc * 0.2, rightArmZ: -2.35 + arc * 0.2, leftForearmX: -0.25, rightForearmX: -0.25, leftKneeX: (1 - arc) * 0.38, rightKneeX: (1 - arc) * 0.38 };
    },
  },
  {
    id: 'twirl_dip', label: '转身下腰', category: 'dance', emotion: 'happy',
    pose: ({ p }) => ({ hipsYOffset: -0.08, hipsRotY: Math.sin(p * 1.8) * 0.4, spineRotX: -0.22, headRotZ: 0.18, leftArmZ: 1.8, rightArmZ: -1.2, leftKneeX: 0.28, rightKneeX: 0.14 }),
  },
  {
    id: 'idol_pose', label: '偶像亮相定格', category: 'dance', emotion: 'wink',
    pose: () => ({ hipsX: -0.06, hipsRotZ: -0.1, spineRotZ: 0.12, headRotZ: -0.16, leftArmZ: 2.1, leftForearmX: -0.65, rightArmZ: -0.78, rightForearmX: -1.25 }),
  },
  {
    id: 'rock_guitar', label: '空气吉他', category: 'dance', emotion: 'excited',
    pose: ({ p }) => ({ hipsRotY: -0.25, spineRotX: 0.12, headRotX: Math.sin(p * 4) * 0.15, leftArmX: -0.85, leftArmZ: 0.65, leftForearmX: -0.95, rightArmX: -0.65, rightArmZ: -0.25, rightForearmX: -0.95 + Math.sin(p * 6) * 0.35 }),
  },
  {
    id: 'air_piano', label: '空气弹钢琴', category: 'dance', emotion: 'happy',
    pose: ({ p }) => ({ spineRotX: 0.08, headRotZ: Math.sin(p * 1.6) * 0.12, leftArmX: -0.75, leftArmZ: 0.28 + Math.sin(p * 3) * 0.12, leftForearmX: -0.9, rightArmX: -0.75, rightArmZ: -0.28 + Math.cos(p * 3) * 0.12, rightForearmX: -0.9 }),
  },
  {
    id: 'conductor', label: '交响指挥家', category: 'dance', emotion: 'excited',
    pose: ({ p }) => ({ spineRotX: -0.05, headRotX: Math.sin(p * 2) * 0.1, rightArmX: -1.1 + Math.cos(p * 3) * 0.35, rightArmZ: -0.5 + Math.sin(p * 3) * 0.45, rightForearmX: -0.45, leftArmX: -0.8, leftArmZ: 0.6 + Math.cos(p * 1.5) * 0.25, leftForearmX: -0.65 }),
  },
  {
    id: 'disco_point', label: '迪斯科指天', category: 'dance', emotion: 'excited',
    pose: ({ p }) => ({ hipsX: Math.sin(p * 2.5) * 0.1, hipsRotZ: Math.sin(p * 2.5) * 0.12, rightArmX: 0.16, rightArmZ: -2.55, rightForearmX: -0.15, leftArmZ: 0.65, leftForearmX: -1.3, leftKneeX: Math.abs(Math.sin(p * 2.5)) * 0.25 }),
  },
  {
    id: 'kick_step', label: '欢快踢踏舞', category: 'dance', emotion: 'happy',
    pose: ({ p }) => {
      const s = Math.sin(p * 3.2);
      return { hipsYOffset: Math.abs(s) * 0.05, leftLegX: Math.max(0, s) * 0.68, rightLegX: Math.max(0, -s) * 0.68, leftArmZ: 0.8 + s * 0.35, rightArmZ: -0.8 + s * 0.35 };
    },
  },
  {
    id: 'waltz_sway', label: '华尔兹摇曳', category: 'dance', emotion: 'happy',
    pose: ({ p }) => ({ hipsX: Math.sin(p * 1.5) * 0.12, spineRotZ: -Math.sin(p * 1.5) * 0.12, headRotZ: Math.sin(p * 1.5) * 0.1, leftArmX: -0.75, leftArmZ: 1.05, leftForearmX: -0.6, rightArmX: -0.55, rightArmZ: -0.9, rightForearmX: -0.8 }),
  },

  // 5. 日常陪伴 (10)
  {
    id: 'think', label: '托腮思考', category: 'daily', emotion: 'thinking',
    pose: () => ({ spineRotX: 0.06, headRotZ: -0.16, headRotX: 0.08, rightArmX: -0.9, rightArmZ: -0.24, rightForearmX: -1.2, leftArmZ: 0.32 }),
  },
  {
    id: 'knock_screen', label: '敲屏提醒', category: 'daily', emotion: 'excited',
    pose: ({ p }) => ({ hipsYOffset: Math.abs(Math.sin(p * 2.2)) * 0.05, spineRotX: 0.22, headRotX: -0.14, headRotZ: Math.sin(p * 2.5) * 0.14, rightArmX: -1.35 + Math.sin(p * 4.5) * 0.28, rightArmZ: -0.25 + Math.sin(p * 4.5) * 0.22, rightForearmX: -0.75 + Math.sin(p * 4.5) * 0.35, leftArmZ: 0.45, leftForearmX: -0.5 }),
  },
  {
    id: 'stretch', label: '伸个懒腰', category: 'daily', emotion: 'sleepy',
    pose: ({ p }) => ({ hipsYOffset: 0.06, spineRotX: -0.12, spineRotZ: Math.sin(p * 1.5) * 0.08, headRotX: -0.18, headRotZ: -Math.sin(p * 1.5) * 0.1, leftArmX: 0.22, leftArmZ: 2.55, leftForearmX: -0.18, rightArmX: 0.22, rightArmZ: -2.55, rightForearmX: -0.18 }),
  },
  {
    id: 'yawn_sleepy', label: '打个哈欠', category: 'daily', emotion: 'sleepy',
    pose: ({ p }) => ({ hipsYOffset: -0.02, spineRotX: 0.06, headRotX: -0.12 + Math.sin(p * 1.5) * 0.06, rightArmX: -1.05, rightArmZ: -0.2, rightForearmX: -1.35, leftArmZ: 0.2 }),
  },
  {
    id: 'read_book', label: '静心阅读', category: 'daily', emotion: 'thinking',
    pose: () => ({ spineRotX: 0.1, headRotX: 0.26, leftArmX: -0.68, leftArmZ: 0.2, leftForearmX: -1.05, rightArmX: -0.68, rightArmZ: -0.2, rightForearmX: -1.05 }),
  },
  {
    id: 'typing_air', label: '陪你敲代码', category: 'daily', emotion: 'happy',
    pose: ({ p }) => ({ spineRotX: 0.12, headRotX: 0.15, leftArmX: -0.62 + Math.sin(p * 7) * 0.08, leftForearmX: -0.95, rightArmX: -0.62 + Math.cos(p * 7) * 0.08, rightForearmX: -0.95 }),
  },
  {
    id: 'sip_tea', label: '喝水品茶', category: 'daily', emotion: 'happy',
    pose: ({ p }) => ({ headRotX: -0.05 + Math.sin(p * 1.8) * 0.06, rightArmX: -0.95, rightArmZ: -0.2, rightForearmX: -1.35, leftArmZ: 0.24 }),
  },
  {
    id: 'look_watch', label: '看表报时', category: 'daily', emotion: 'wink',
    pose: () => ({ headRotX: 0.2, headRotY: -0.24, leftArmX: -0.82, leftArmZ: 0.18, leftForearmX: -1.15, rightArmZ: -0.24 }),
  },
  {
    id: 'check_around', label: '四处巡视', category: 'daily', emotion: 'surprised',
    pose: ({ p }) => ({ hipsRotY: Math.sin(p * 1.6) * 0.3, headRotY: Math.sin(p * 1.6) * 0.45, rightArmX: -1.25, rightArmZ: -0.3, rightForearmX: -1.4, leftArmZ: 0.35 }),
  },
  {
    id: 'proud_chest', label: '叉腰得意', category: 'daily', emotion: 'happy',
    pose: () => ({ spineRotX: -0.1, headRotX: -0.12, leftArmZ: 0.68, rightArmZ: -0.68, leftForearmX: -1.25, rightForearmX: -1.25 }),
  },

  // 6. 活力运动 (10)
  {
    id: 'jog_place', label: '原地慢跑', category: 'sport', emotion: 'excited',
    pose: ({ p }) => {
      const s = Math.sin(p * 4.5);
      return { hipsYOffset: Math.abs(s) * 0.08, spineRotX: 0.1, leftArmX: s * 0.75, rightArmX: -s * 0.75, leftForearmX: -1.1, rightForearmX: -1.1, leftLegX: -s * 0.45, rightLegX: s * 0.45, leftKneeX: Math.max(0, s) * 0.75, rightKneeX: Math.max(0, -s) * 0.75 };
    },
  },
  {
    id: 'jumping_jack', label: '活力开合跳', category: 'sport', emotion: 'excited',
    pose: ({ p }) => {
      const t = Math.abs(Math.sin(p * 3.5));
      return { hipsYOffset: t * 0.16, leftArmZ: 0.25 + t * 2.25, rightArmZ: -0.25 - t * 2.25, leftLegZ: 0.04 + t * 0.28, rightLegZ: -0.04 - t * 0.28 };
    },
  },
  {
    id: 'squat_bounce', label: '元气深蹲', category: 'sport', emotion: 'happy',
    pose: ({ p }) => {
      const d = (Math.sin(p * 2.5) + 1) * 0.5;
      return { hipsYOffset: -d * 0.22, spineRotX: d * 0.28, leftArmX: -d * 0.95, rightArmX: -d * 0.95, leftLegX: -d * 0.52, rightLegX: -d * 0.52, leftKneeX: d * 0.98, rightKneeX: d * 0.98 };
    },
  },
  {
    id: 'yoga_tree', label: '瑜伽树式平衡', category: 'sport', emotion: 'happy',
    pose: ({ p }) => ({ hipsRotZ: Math.sin(p * 1.2) * 0.04, leftArmZ: 2.55, rightArmZ: -2.55, leftForearmX: -0.35, rightForearmX: -0.35, rightLegX: -0.42, rightLegZ: -0.32, rightKneeX: 1.05 }),
  },
  {
    id: 'ballet_arabesque', label: '芭蕾伸展', category: 'sport', emotion: 'happy',
    pose: () => ({ spineRotX: 0.24, headRotX: -0.18, leftArmX: -1.1, leftArmZ: 0.35, rightArmX: 0.45, rightArmZ: -0.95, rightLegX: 0.72 }),
  },
  {
    id: 'swim_stroke', label: '空气蛙泳', category: 'sport', emotion: 'excited',
    pose: ({ p }) => ({ spineRotX: 0.16, leftArmX: -0.8 + Math.sin(p * 3) * 0.5, leftArmZ: 0.5 + Math.cos(p * 3) * 0.6, rightArmX: -0.8 + Math.sin(p * 3) * 0.5, rightArmZ: -0.5 - Math.cos(p * 3) * 0.6 }),
  },
  {
    id: 'skip_rope', label: '空气跳绳', category: 'sport', emotion: 'excited',
    pose: ({ p }) => ({ hipsYOffset: Math.abs(Math.sin(p * 4.5)) * 0.14, leftArmZ: 0.75, rightArmZ: -0.75, leftForearmX: -0.7 + Math.sin(p * 4.5) * 0.25, rightForearmX: -0.7 + Math.sin(p * 4.5) * 0.25, leftKneeX: 0.16, rightKneeX: 0.16 }),
  },
  {
    id: 'boxing_jab', label: '轻快拳击操', category: 'sport', emotion: 'wink',
    pose: ({ p }) => {
      const punch = Math.sin(p * 4.2);
      return { hipsRotY: punch * 0.24, leftArmX: -1.05 - Math.max(0, punch) * 0.4, leftForearmX: -1.2 + Math.max(0, punch) * 1.0, rightArmX: -1.05 - Math.max(0, -punch) * 0.4, rightForearmX: -1.2 + Math.max(0, -punch) * 1.0 };
    },
  },
  {
    id: 'sword_draw', label: '帅气拔剑势', category: 'sport', emotion: 'wink',
    pose: () => ({ hipsRotY: -0.35, spineRotY: 0.22, rightArmX: -1.1, rightArmZ: -1.35, rightForearmX: -0.25, leftArmZ: 0.65, leftLegX: -0.22, rightLegX: 0.24 }),
  },
  {
    id: 'hero_land', label: '英雄降落定格', category: 'sport', emotion: 'excited',
    pose: () => ({ hipsYOffset: -0.2, spineRotX: 0.34, headRotX: -0.24, rightArmX: -0.9, rightArmZ: -0.2, leftArmX: 0.55, leftArmZ: 0.65, leftLegX: -0.58, leftKneeX: 1.05, rightLegX: 0.38, rightKneeX: 0.85 }),
  },

  // 7. 趣味交互与特别动作 (10)
  {
    id: 'drag_dangle', label: '悬空晃脚', category: 'special', emotion: 'surprised',
    pose: ({ p }) => ({ hipsYOffset: 0.18, hipsRotZ: Math.sin(p * 1.8) * 0.12, spineRotX: 0.14, headRotZ: -Math.sin(p * 1.8) * 0.16, leftArmZ: 1.15 + Math.sin(p * 2.5) * 0.25, rightArmZ: -1.15 - Math.sin(p * 2.5) * 0.25, leftArmX: -0.3, rightArmX: -0.3, leftLegX: 0.35 + Math.sin(p * 3.8) * 0.45, rightLegX: 0.35 - Math.sin(p * 3.8) * 0.45, leftKneeX: 0.45 + Math.max(0, Math.cos(p * 3.8)) * 0.35, rightKneeX: 0.45 + Math.max(0, -Math.cos(p * 3.8)) * 0.35 }),
  },
  {
    id: 'float_zen', label: '冥想悬浮感', category: 'special', emotion: 'sleepy',
    pose: ({ p }) => ({ hipsYOffset: 0.12 + Math.sin(p * 1.6) * 0.04, leftArmZ: 0.55, rightArmZ: -0.55, leftForearmX: -0.95, rightForearmX: -0.95, leftLegX: -0.45, rightLegX: -0.45, leftKneeX: 1.15, rightKneeX: 1.15 }),
  },
  {
    id: 'magic_cast', label: '魔法施法手势', category: 'special', emotion: 'excited',
    pose: ({ p }) => ({ spineRotX: -0.06, leftArmX: -1.05, leftArmZ: 0.72 + Math.sin(p * 3.5) * 0.2, rightArmX: -1.05, rightArmZ: -0.72 - Math.sin(p * 3.5) * 0.2, leftForearmX: -0.5, rightForearmX: -0.5 }),
  },
  {
    id: 'listen_ear', label: '侧耳倾听', category: 'special', emotion: 'thinking',
    pose: () => ({ headRotZ: 0.24, headRotY: -0.22, rightArmX: -1.15, rightArmZ: -0.35, rightForearmX: -1.4, leftArmZ: 0.24 }),
  },
  {
    id: 'whisper_secret', label: '说悄悄话', category: 'special', emotion: 'wink',
    pose: () => ({ spineRotX: 0.15, headRotZ: -0.1, rightArmX: -1.15, rightArmZ: -0.15, rightForearmX: -1.35, leftArmZ: 0.26 }),
  },
  {
    id: 'pray_wish', label: '合十许愿', category: 'special', emotion: 'shy',
    pose: () => ({ spineRotX: 0.05, headRotX: 0.14, leftArmX: -0.78, leftArmZ: 0.1, leftForearmX: -1.3, rightArmX: -0.78, rightArmZ: -0.1, rightForearmX: -1.3 }),
  },
  {
    id: 'dab_pose', label: '潮流定格', category: 'special', emotion: 'wink',
    pose: () => ({ hipsRotY: 0.25, headRotX: 0.24, headRotZ: 0.28, leftArmX: -1.1, leftArmZ: 0.35, leftForearmX: -1.1, rightArmX: 0.18, rightArmZ: -2.35, rightForearmX: -0.12 }),
  },
  {
    id: 'lean_rail', label: '靠边小憩', category: 'special', emotion: 'sleepy',
    pose: () => ({ hipsX: 0.08, hipsRotZ: 0.1, spineRotZ: -0.12, headRotZ: 0.16, leftArmZ: 0.55, rightArmZ: -0.35, rightForearmX: -0.9 }),
  },
  {
    id: 'star_gaze', label: '仰望星空', category: 'special', emotion: 'happy',
    pose: ({ p }) => ({ spineRotX: -0.14, headRotX: -0.34, headRotZ: Math.sin(p) * 0.08, leftArmZ: 0.45, rightArmZ: -0.45, leftForearmX: -0.6, rightForearmX: -0.6 }),
  },
  {
    id: 'stumble_recover', label: '踉跄站稳', category: 'special', emotion: 'surprised',
    pose: ({ p }) => ({ hipsX: Math.sin(p * 4) * 0.09, hipsRotZ: Math.sin(p * 4) * 0.12, spineRotZ: -Math.sin(p * 4) * 0.14, leftArmZ: 1.2 + Math.sin(p * 4) * 0.3, rightArmZ: -1.2 + Math.sin(p * 4) * 0.3 }),
  },
  {
    id: 'moon_glide', label: '太空滑步', category: 'dance', emotion: 'wink',
    pose: ({ p }) => ({ hipsX: Math.sin(p * 1.8) * 0.14, hipsRotY: Math.cos(p * 1.8) * 0.22, leftArmZ: 0.65, rightArmZ: -0.85, leftLegX: Math.sin(p * 3.6) * 0.35, rightLegX: -Math.sin(p * 3.6) * 0.35, leftKneeX: Math.max(0, Math.cos(p * 3.6)) * 0.38, rightKneeX: Math.max(0, -Math.cos(p * 3.6)) * 0.38 }),
  },
  {
    id: 'hip_groove', label: '律动摆胯', category: 'dance', emotion: 'happy',
    pose: ({ p }) => ({ hipsX: Math.sin(p * 3.2) * 0.15, hipsRotZ: Math.sin(p * 3.2) * 0.18, spineRotZ: -Math.sin(p * 3.2) * 0.14, leftArmZ: 0.72, rightArmZ: -0.72, leftForearmX: -1.1, rightForearmX: -1.1 }),
  },
  {
    id: 'sigh_slump', label: '疲惫垮肩', category: 'emotion', emotion: 'sleepy',
    pose: () => ({ hipsYOffset: -0.04, spineRotX: 0.18, headRotX: 0.24, leftArmZ: 0.12, rightArmZ: -0.12, leftForearmX: -0.1, rightForearmX: -0.1 }),
  },
  {
    id: 'ear_wiggle', label: '竖耳倾听', category: 'cute', emotion: 'surprised',
    pose: ({ p }) => ({ headRotZ: Math.sin(p * 3.8) * 0.18, headRotX: -0.06, leftArmZ: 0.42, rightArmZ: -0.42 }),
  },
  {
    id: 'tail_sway', label: '开心摇摆', category: 'cute', emotion: 'happy',
    pose: ({ p }) => ({ hipsRotY: Math.sin(p * 4) * 0.28, spineRotY: -Math.sin(p * 4) * 0.15, leftArmZ: 0.55, rightArmZ: -0.55, leftForearmX: -0.5, rightForearmX: -0.5 }),
  },
  {
    id: 'nap_lean', label: '歪头打盹', category: 'daily', emotion: 'sleepy',
    pose: ({ p }) => ({ spineRotX: 0.08, headRotZ: 0.28 + Math.sin(p * 1.2) * 0.06, headRotX: 0.14, leftArmZ: 0.22, rightArmZ: -0.22 }),
  },
  {
    id: 'organize_desk', label: '整理桌面', category: 'daily', emotion: 'happy',
    pose: ({ p }) => ({ spineRotX: 0.16, leftArmX: -0.75, leftArmZ: 0.2 + Math.sin(p * 3) * 0.25, leftForearmX: -0.75, rightArmX: -0.75, rightArmZ: -0.2 - Math.cos(p * 3) * 0.25, rightForearmX: -0.75 }),
  },
  ...EXTRA_PRESET_ACTIONS,
  ...TRIPO_PRESET_ACTIONS,
];

export const ACTION_POSES = Object.fromEntries(
  PRESET_ACTIONS.map((item) => [item.id, item.pose]),
) as Record<Exclude<ActionType, 'none'>, PoseFunction>;

export const ALL_ACTION_IDS = PRESET_ACTIONS.map((item) => item.id) as ReadonlyArray<Exclude<ActionType, 'none'>>;
