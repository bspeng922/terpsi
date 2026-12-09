/**
 * AvatarPalettes — Curated outfit color presets, part metadata, and palette merging/sanitization.
 *
 * CALLING SPEC:
 *   OUTFIT_PRESETS: readonly OutfitPreset[]
 *   PALETTE_PARTS: readonly { key: keyof Required<AvatarPalette>; label: string }[]
 *   resolveAvatarPalette(base: AvatarPalette, override?: Partial<AvatarPalette>) -> Required<AvatarPalette>
 *   sanitizePaletteOverride(raw: unknown) -> Partial<AvatarPalette>
 *   Side effects: None (pure functions).
 */
import type { AvatarPalette } from '../types/terpsi';

export interface OutfitPreset {
  id: string;
  name: string;
  hint: string;
  palette: Partial<AvatarPalette>;
}

export const PALETTE_PARTS: ReadonlyArray<{ key: keyof Required<AvatarPalette>; label: string }> = [
  { key: 'primary', label: '主裙装 / 上衣' },
  { key: 'secondary', label: '胸衣 / 束腰' },
  { key: 'boots', label: '靴鞋 / 腿饰' },
  { key: 'accent', label: '饰品与光效' },
  { key: 'hair', label: '头发发色' },
  { key: 'eye', label: '双眸瞳色' },
  { key: 'skin', label: '角色肤色' },
];

export const OUTFIT_PRESETS: readonly OutfitPreset[] = [
  {
    id: 'celestial',
    name: '白金圣咏',
    hint: '象牙白与流金礼服',
    palette: { primary: '#f6f1e7', secondary: '#243554', boots: '#1f2b44', accent: '#e4b76c', hair: '#2e3856', eye: '#e6a84c' },
  },
  {
    id: 'sakura',
    name: '樱花恋曲',
    hint: '浅粉裙摆配酒红点缀',
    palette: { primary: '#fce5ec', secondary: '#8c405b', boots: '#6d3048', accent: '#f3b2c3', hair: '#f7d8e2', eye: '#d96c8a' },
  },
  {
    id: 'cyber',
    name: '霓虹夜幕',
    hint: '深空黑搭天青光效',
    palette: { primary: '#212938', secondary: '#344560', boots: '#19202d', accent: '#58c7f3', hair: '#cde0f5', eye: '#4cc9f0' },
  },
  {
    id: 'matcha',
    name: '抹茶森系',
    hint: '薄荷绿与栗棕格调',
    palette: { primary: '#d7ece1', secondary: '#4d6153', boots: '#5c493e', accent: '#e5b769', hair: '#695346', eye: '#6da876' },
  },
  {
    id: 'academy',
    name: '星海学院',
    hint: '海军绀青与奶白领结',
    palette: { primary: '#eef2f9', secondary: '#273b69', boots: '#202b47', accent: '#d8a64c', hair: '#1f2842', eye: '#5787d6' },
  },
  {
    id: 'lavender',
    name: '紫罗兰梦境',
    hint: '淡紫纱裙与月光银发',
    palette: { primary: '#ebe4f7', secondary: '#544274', boots: '#3f3159', accent: '#c9a6f2', hair: '#e8e4f3', eye: '#9977d9' },
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

export function sanitizePaletteOverride(raw: unknown): Partial<AvatarPalette> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Partial<AvatarPalette> = {};
  for (const { key } of PALETTE_PARTS) {
    const val = src[key];
    if (isValidHexColor(val)) out[key] = val.trim().toLowerCase();
  }
  return out;
}

export function resolveAvatarPalette(
  base: AvatarPalette,
  override?: Partial<AvatarPalette>,
): Required<AvatarPalette> {
  const safe = override ? sanitizePaletteOverride(override) : {};
  const secondary = safe.secondary ?? base.secondary;
  return {
    primary: safe.primary ?? base.primary,
    secondary,
    boots: safe.boots ?? base.boots ?? secondary,
    accent: safe.accent ?? base.accent,
    hair: safe.hair ?? base.hair,
    eye: safe.eye ?? base.eye,
    skin: safe.skin ?? base.skin,
  };
}
