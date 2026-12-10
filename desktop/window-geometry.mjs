/**
 * WindowGeometry — Pure deterministic geometry, edge-overhang, and work-area layout
 * calculations for the floating transparent desktop pet window.
 *
 * CALLING SPEC:
 *   layoutMetrics(layout) -> LayoutMetrics
 *   defaultPosition(display, layout) -> { x, y }
 *   getDisplayWorkArea(screen, point, metrics) -> Rectangle
 *   fitPosition(point, metrics, area) -> { x, y }
 *   computeEdgeState(bounds, layout, metrics, area) -> DesktopEdgeState
 *   contains(bounds, point) -> boolean
 *   nextCursorPoll(point, bounds, cursor, idleCursor, active, now?) -> { nearby, delay, idleCursor }
 *   Side effects: None (pure geometric calculations).
 */
import { BASE_STAGE_HEIGHT, BASE_STAGE_WIDTH, BUBBLE_BAND, CHAT_BAND } from './pet-layout.mjs';

export const MIN_OVERLAY_WIDTH = 264;
export const EDGE_OVERHANG = { x: 42, top: 12, bottom: 4 };
export const EDGE_TRIGGER_GAP = 6;

export function layoutMetrics(layout) {
  const { scale } = layout;
  const stageWidth = Math.round(BASE_STAGE_WIDTH * scale);
  const stageHeight = Math.round(BASE_STAGE_HEIGHT * scale);
  // Keep overlay bands permanently reserved inside the transparent click-through window so
  // showing or auto-dismissing bubbles/chat never resizes the Win32/WebGL surface.
  const bubbleHeight = BUBBLE_BAND;
  const chatHeight = CHAT_BAND;
  const width = Math.max(stageWidth, MIN_OVERLAY_WIDTH);
  const height = stageHeight + bubbleHeight + chatHeight;
  const sidePad = Math.floor((width - stageWidth) / 2);
  const topPad = layout.placement === 'bottom' ? 0 : bubbleHeight;
  const bottomPad = height - topPad - stageHeight;
  return { scale, stageWidth, stageHeight, width, height, bubbleHeight, chatHeight, sidePad, topPad, bottomPad };
}

export function defaultPosition(display, layout) {
  const area = display.workArea;
  const metrics = layoutMetrics(layout);
  return {
    x: area.x + area.width - metrics.stageWidth - metrics.sidePad - 16,
    y: area.y + area.height - metrics.stageHeight - metrics.topPad - 14,
  };
}

export function getDisplayWorkArea(screen, point, metrics) {
  const center = { x: Math.round(point.x + metrics.width / 2), y: Math.round(point.y + metrics.height / 2) };
  return screen.getDisplayNearestPoint(center).workArea;
}

export function fitPosition(point, metrics, area) {
  const { x, y, width, height } = area;
  const horizontalRoom = Math.max(0, width - metrics.stageWidth);
  const verticalRoom = Math.max(0, height - metrics.stageHeight);
  const overhangX = Math.min(horizontalRoom, Math.round(EDGE_OVERHANG.x * metrics.scale));
  const minX = x - overhangX - metrics.sidePad;
  const maxX = x + horizontalRoom + overhangX - metrics.sidePad;
  const minY = y - Math.min(verticalRoom, EDGE_OVERHANG.top) - metrics.topPad;
  const maxY = y + verticalRoom + Math.min(verticalRoom, EDGE_OVERHANG.bottom) - metrics.topPad;
  return {
    x: Math.round(Math.max(minX, Math.min(point.x, maxX))),
    y: Math.round(Math.max(minY, Math.min(point.y, maxY))),
  };
}

export function computeEdgeState(bounds, layout, metrics, area) {
  const stageLeft = bounds.x + metrics.sidePad;
  const stageRight = stageLeft + metrics.stageWidth;
  const stageTop = bounds.y + metrics.topPad;
  const stageBottom = stageTop + metrics.stageHeight;

  const edges = [];
  if (stageLeft <= area.x + EDGE_TRIGGER_GAP) edges.push('left');
  if (stageRight >= area.x + area.width - EDGE_TRIGGER_GAP) edges.push('right');
  if (stageTop <= area.y + EDGE_TRIGGER_GAP) edges.push('top');
  if (stageBottom >= area.y + area.height - EDGE_TRIGGER_GAP) edges.push('bottom');

  return {
    scale: metrics.scale,
    edges,
    bubblePlacement: layout.placement,
    overhang: {
      left: Math.max(0, Math.round(area.x - bounds.x)),
      right: Math.max(0, Math.round(bounds.x + metrics.width - (area.x + area.width))),
      top: Math.max(0, Math.round(area.y - bounds.y)),
      bottom: Math.max(0, Math.round(bounds.y + metrics.height - (area.y + area.height))),
    },
  };
}

export function contains(bounds, point) {
  return point.x >= bounds.x && point.x < bounds.x + bounds.width &&
    point.y >= bounds.y && point.y < bounds.y + bounds.height;
}

export function nextCursorPoll(point, bounds, cursor, idleCursor, active, now = performance.now()) {
  const nearby = point.x >= -50 && point.y >= -50 && point.x <= bounds.width + 50 && point.y <= bounds.height + 50;
  if (nearby || active) return { nearby, delay: 30, idleCursor: null };
  const sameIdle = Boolean(idleCursor && idleCursor.x === cursor.x && idleCursor.y === cursor.y);
  const nextIdle = sameIdle ? idleCursor : { x: cursor.x, y: cursor.y, since: now };
  const dist = Math.hypot(Math.max(0, -point.x, point.x - bounds.width), Math.max(0, -point.y, point.y - bounds.height));
  const delay = sameIdle && now - nextIdle.since > 1500 ? 350 : dist > 300 ? 220 : 100;
  return { nearby, delay, idleCursor: nextIdle };
}
