export const BASE_STAGE_WIDTH = 216;
export const BASE_STAGE_HEIGHT = 272;
export const BUBBLE_BAND = 148;
export const CHAT_BAND = 46;
export const MIN_PET_SCALE = 0.65;
export const MAX_PET_SCALE = 2;

/** @param {unknown} value */
export function clampPetScale(value, fallback = 1) {
  const numeric = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return fallback;
  return Math.round(Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, numeric)) * 100) / 100;
}

/**
 * @param {{ scale: number, showBubble: boolean, showChat: boolean }} layout
 * @param {{ width: number, height: number }} workArea
 */
export function fitPetScale(layout, workArea) {
  const overlays = (layout.showBubble ? BUBBLE_BAND : 0) + (layout.showChat ? CHAT_BAND : 0);
  const widthLimit = workArea.width / BASE_STAGE_WIDTH;
  const heightLimit = (workArea.height - overlays) / BASE_STAGE_HEIGHT;
  const displayLimit = Math.floor(Math.min(widthLimit, heightLimit) * 100) / 100;
  return Math.max(0.01, Math.min(layout.scale, displayLimit));
}
