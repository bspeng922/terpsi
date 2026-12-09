import type { BackdropId } from '../types/terpsi';

export type Atmosphere = 'butterflies' | 'petals' | 'stars' | 'snow';

export interface BackdropTheme {
  /** Colour used by stage props, visualizer bars and accent lights. */
  accent: number;
  sky: number;
  key: number;
  rim: number;
}

export interface BackdropDefinition {
  id: BackdropId;
  label: string;
  hint: string;
  /** Swatch shown in settings; kept as CSS colour for the UI layer. */
  swatch: string;
  theme: BackdropTheme;
  atmosphere?: Atmosphere;
}

/**
 * Single source of truth for stage lighting. Adding a new mood only requires
 * appending an entry here and to the `BackdropId` union.
 */
export const BACKDROPS: readonly BackdropDefinition[] = [
  {
    id: 'studio-dusk',
    label: '暖金舞台',
    hint: '金色主光 + 冷色轮廓光',
    swatch: '#181e2c',
    theme: { accent: 0xe2b46a, sky: 0xdce8ff, key: 0xfff0db, rim: 0x9dc7ff },
  },
  {
    id: 'ivory-desk',
    label: '象牙工作台',
    hint: '明亮柔和，适合白天办公',
    swatch: '#e7e2d9',
    theme: { accent: 0xc28638, sky: 0xffffff, key: 0xfff6db, rim: 0xffe6c4 },
  },
  {
    id: 'midnight-stage',
    label: '午夜冷蓝',
    hint: '低照度霓虹氛围',
    swatch: '#0e1624',
    theme: { accent: 0x59b4e3, sky: 0xacc1ef, key: 0xddedff, rim: 0x779fff },
  },
  {
    id: 'butterfly-garden',
    label: '蝴蝶庭院',
    hint: '青绿轮廓光，蝴蝶轻绕',
    swatch: '#4c9e91',
    theme: { accent: 0xa18cdc, sky: 0xc9f9ec, key: 0xfff3dc, rim: 0x80f2cf },
    atmosphere: 'butterflies',
  },
  {
    id: 'cherry-blossom',
    label: '落樱花瓣',
    hint: '淡粉侧光，花瓣飘落',
    swatch: '#d77d9d',
    theme: { accent: 0xef8bb3, sky: 0xffe7ec, key: 0xffeee4, rim: 0xffaed4 },
    atmosphere: 'petals',
  },
  {
    id: 'starlight',
    label: '星光夜幕',
    hint: '紫蓝轮廓光，金色星芒',
    swatch: '#7460ac',
    theme: { accent: 0xf1c980, sky: 0xc2c2f4, key: 0xf3e5ff, rim: 0xad8afa },
    atmosphere: 'stars',
  },
  {
    id: 'snowfall',
    label: '松林雪花',
    hint: '冰蓝轮廓光，雪花缓落',
    swatch: '#81add0',
    theme: { accent: 0x88c6f4, sky: 0xe3f1ff, key: 0xeef7ff, rim: 0xa0d9ff },
    atmosphere: 'snow',
  },
];

export function getBackdrop(id: BackdropId): BackdropDefinition {
  return BACKDROPS.find((backdrop) => backdrop.id === id) ?? BACKDROPS[0];
}
