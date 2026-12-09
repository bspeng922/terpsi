/**
 * BuiltInMotions — Registry of bundled full-skeleton keyframe motion clips extracted
 * from character showcase assets (playable on every built-in and custom humanoid avatar).
 *
 * CALLING SPEC:
 *   BUILTIN_MOTION_CLIPS: readonly BuiltInMotionClip[]
 *   BUILTIN_MOTION_MAP: ReadonlyMap<string, BuiltInMotionClip>
 *   getBuiltInMotionContent(id: string) -> MotionContent | undefined
 *   isBuiltInMotionId(id: string) -> boolean
 *   Side effects: None (pure static data registry).
 */
import lacrimosaStandShow from '../assets/motions/lacrimosa-stand-show.json';
import nanallyExtraAttack from '../assets/motions/nanally-extra-attack.json';
import nanallySpinStrike from '../assets/motions/nanally-spin-strike.json';
import shibahuDanceShow from '../assets/motions/shibahu-dance-show.json';
import type { MotionContent } from '../types/motions';
import type { BuiltInAvatarId } from '../types/terpsi';

const nanallyExtraAttackNativeUrl = new URL('../assets/motions/nanally-extra-attack.tmot', import.meta.url).href;
const nanallySpinStrikeNativeUrl = new URL('../assets/motions/nanally-spin-strike.tmot', import.meta.url).href;
const lacrimosaStandShowNativeUrl = new URL('../assets/motions/lacrimosa-stand-show.tmot', import.meta.url).href;
const shibahuDanceShowNativeUrl = new URL('../assets/motions/shibahu-dance-show.tmot', import.meta.url).href;

export interface BuiltInMotionClip {
  id: 'builtin-nanally-skill' | 'builtin-nanally-spin' | 'builtin-lacrimosa-show' | 'builtin-shibahu-show';
  name: string;
  shortLabel: string;
  description: string;
  duration: number;
  beats: number;
  bpm: number;
  content: MotionContent;
  nativeTarget?: BuiltInAvatarId;
  nativeUrl?: string;
}

export const BUILTIN_MOTION_CLIPS: readonly BuiltInMotionClip[] = [
  {
    id: 'builtin-nanally-skill',
    name: '娜娜莉·异能连击',
    shortLabel: '异能连击',
    description: '完整 7.7 秒战斗连招：蓄力下蹲、360° 凌空回旋突击与帅气收招定格（娜娜莉原生全骨骼）',
    duration: nanallyExtraAttack.duration,
    beats: 16,
    bpm: 125,
    content: nanallyExtraAttack as MotionContent,
    nativeTarget: 'nanally',
    nativeUrl: nanallyExtraAttackNativeUrl,
  },
  {
    id: 'builtin-nanally-spin',
    name: '娜娜莉·回旋突击',
    shortLabel: '回旋突击',
    description: '3.6 秒高燃凌空回旋精华段，适合快速展示或编入 8 拍舞蹈编排（娜娜莉原生全骨骼）',
    duration: nanallySpinStrike.duration,
    beats: 8,
    bpm: 135,
    content: nanallySpinStrike as MotionContent,
    nativeTarget: 'nanally',
    nativeUrl: nanallySpinStrikeNativeUrl,
  },
  {
    id: 'builtin-lacrimosa-show',
    name: 'Lacrimosa·优雅亮相',
    shortLabel: '优雅亮相',
    description: '13.2 秒原厂待机亮相表演，转身仪态舒展、可无缝循环（Lacrimosa 原生全骨骼）',
    duration: lacrimosaStandShow.duration,
    beats: 24,
    bpm: 109,
    content: lacrimosaStandShow as MotionContent,
    nativeTarget: 'lacrimosa',
    nativeUrl: lacrimosaStandShowNativeUrl,
  },
  {
    id: 'builtin-shibahu-show',
    name: 'Shibahu·轻快独舞',
    shortLabel: '轻快独舞',
    description: '10.6 秒元气节奏摆动与转身定格，轻松适配各类曲风（Shibahu 原生全骨骼）',
    duration: shibahuDanceShow.duration,
    beats: 24,
    bpm: 135,
    content: shibahuDanceShow as MotionContent,
    nativeTarget: 'shibahu',
    nativeUrl: shibahuDanceShowNativeUrl,
  },
];

export const BUILTIN_MOTION_MAP: ReadonlyMap<string, BuiltInMotionClip> = new Map(
  BUILTIN_MOTION_CLIPS.map((clip) => [clip.id, clip]),
);

export function getBuiltInMotionContent(id: string): MotionContent | undefined {
  return BUILTIN_MOTION_MAP.get(id)?.content;
}

export function getBuiltInMotionMeta(id: string): BuiltInMotionClip | undefined {
  return BUILTIN_MOTION_MAP.get(id);
}

export function isBuiltInMotionId(id: string): boolean {
  return BUILTIN_MOTION_MAP.has(id);
}
