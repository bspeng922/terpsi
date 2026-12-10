/**
 * StageInteraction — Raycasting hit-testing, cursor tracking, click-sequence gestures,
 * drag-and-lift window interaction, wheel scaling, and context-menu handling for the 3D stage.
 *
 * CALLING SPEC:
 *   const interaction = createStageInteraction(options) -> {
 *     getPointerNdc(): { x: number; y: number },
 *     isDragging(): boolean,
 *     hasCursor(): boolean,
 *     getLastCursorUpdate(): number,
 *     markHitboxesDirty(): void,
 *     updateCursor(): void,
 *     cancelPress(): void,
 *     resetForConcert(active: boolean): void,
 *     dispose(): void,
 *   }
 *   Side effects: Registers pointer/wheel/contextmenu/blur listeners on canvas/window and subscribes to bridge.onCursor.
 */
import * as THREE from 'three';
import type { DesktopCursor } from '../desktop';
import { triggerGesture } from '../engine/danceStateMachine';
import type { DanceState } from '../types/terpsi';
import type { createAvatarHitboxes, PetInteraction, PetRegion } from './avatarHitboxes';
import type { HumanoidRig } from './avatarTypes';
import { createPetClickSequence, PET_CLICK_GAP_MS } from './petClickSequence';

const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();
_raycaster.layers.set(1);

export interface StageInteractionOptions {
  domEl: HTMLCanvasElement;
  bridge: Window['terpsi'];
  camera: THREE.PerspectiveCamera;
  hitboxes: ReturnType<typeof createAvatarHitboxes>;
  getCurrentRig: () => HumanoidRig | null;
  isContextLost: () => boolean;
  getProps: () => {
    ecoMode: boolean;
    concertMode: boolean;
    onPetInteract: (type: PetInteraction) => void;
    onScaleWheel: (deltaScale: number) => void;
  };
  danceStateRef: { current: DanceState };
  invalidate: () => void;
}

export function createStageInteraction({
  domEl,
  bridge,
  camera,
  hitboxes,
  getCurrentRig,
  isContextLost,
  getProps,
  danceStateRef,
  invalidate,
}: StageInteractionOptions) {
  let press: { id: number; x: number; y: number; region: PetRegion; ctrl: boolean; modified: boolean; time: number } | null = null;
  let dragMoved = false;
  let hitboxesDirty = false;
  const clicks = createPetClickSequence();
  let clickTimer = 0;
  let cursor: DesktopCursor = null;
  const pointerNdc = { x: 0, y: 0 };
  let cachedRect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  let lastCursorUpdate = -Infinity;
  const intersections: THREE.Intersection[] = [];
  let interactive: boolean | null = false;

  const refreshRect = () => {
    const rect = domEl.getBoundingClientRect();
    cachedRect.left = rect.left;
    cachedRect.top = rect.top;
    cachedRect.right = rect.right;
    cachedRect.bottom = rect.bottom;
    cachedRect.width = rect.width;
    cachedRect.height = rect.height;
    return cachedRect;
  };
  const getRect = () => (cachedRect.width > 0 && cachedRect.height > 0 ? cachedRect : refreshRect());

  const resetClicks = () => {
    window.clearTimeout(clickTimer);
    clicks.reset();
  };

  const hitAt = (clientX: number, clientY: number, rect = getRect()) => {
    const rig = getCurrentRig();
    if (!rig || isContextLost() || rect.width <= 0 || rect.height <= 0
      || clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return undefined;
    if (hitboxesDirty) {
      hitboxes.update(rig);
      hitboxesDirty = false;
    }
    _pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    _raycaster.setFromCamera(_pointer, camera);
    const hit = _raycaster.intersectObjects(hitboxes.objects, false, intersections)[0];
    intersections.length = 0;
    return hit ? hitboxes.regionFor(hit.object) : undefined;
  };

  const updateCursor = () => {
    const props = getProps();
    if (props.concertMode) return;
    lastCursorUpdate = performance.now();
    let hit: PetRegion | undefined;
    let overControl = false;
    if (cursor && !cursor.overPanel && !props.ecoMode) {
      const rect = getRect();
      pointerNdc.x = rect.width > 0 ? THREE.MathUtils.clamp((cursor.x - rect.left) / rect.width * 2 - 1, -1, 1) : 0;
      pointerNdc.y = rect.height > 0 ? THREE.MathUtils.clamp(1 - (cursor.y - rect.top) / rect.height * 2, -1, 1) : 0;
      overControl = Boolean(document.elementFromPoint(cursor.x, cursor.y)?.closest('[data-pet-interactive]'));
      if (!overControl) hit = hitAt(cursor.x, cursor.y, rect);
    } else {
      pointerNdc.x = 0;
      pointerNdc.y = 0;
    }
    const next = Boolean(press || hit || overControl);
    if (next !== interactive) {
      interactive = next;
      bridge.setInteractive(next);
    }
    const style = press ? 'grabbing' : hit ? 'grab' : '';
    if (style !== domEl.style.cursor) domEl.style.cursor = style;
  };

  function cancelPress() {
    resetClicks();
    const pointerId = press?.id;
    press = null;
    if (pointerId !== undefined && domEl.hasPointerCapture(pointerId)) domEl.releasePointerCapture(pointerId);
    if (dragMoved) {
      dragMoved = false;
      bridge.endDrag(false);
      danceStateRef.current = triggerGesture(danceStateRef.current, 'none', 'neutral', 0);
      getProps().onPetInteract('drag_end');
    }
  }

  const onPointerDown = (e: PointerEvent) => {
    const props = getProps();
    if (e.button !== 0 || !e.isPrimary || props.ecoMode || props.concertMode || press) return;
    const hit = hitAt(e.clientX, e.clientY);
    if (!hit) {
      resetClicks();
      return;
    }
    const modified = e.ctrlKey || e.shiftKey || e.altKey || e.metaKey;
    if (modified) resetClicks();
    press = { id: e.pointerId, x: e.screenX, y: e.screenY, region: hit, ctrl: e.ctrlKey, modified, time: performance.now() };
    dragMoved = false;
    domEl.setPointerCapture(e.pointerId);
    updateCursor();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (press?.id !== e.pointerId || dragMoved || Math.hypot(e.screenX - press.x, e.screenY - press.y) < 5) return;
    resetClicks();
    dragMoved = true;
    bridge.startDrag();
    danceStateRef.current = triggerGesture(danceStateRef.current, 'drag_dangle', 'surprised', 1.6);
    invalidate();
    getProps().onPetInteract('drag_start');
  };

  const finishPress = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    if (e.type !== 'pointerup') {
      cancelPress();
      updateCursor();
      invalidate();
      return;
    }
    const completed = press;
    press = null;
    if (domEl.hasPointerCapture(e.pointerId)) domEl.releasePointerCapture(e.pointerId);
    if (dragMoved) {
      resetClicks();
      dragMoved = false;
      bridge.endDrag(true);
      danceStateRef.current = triggerGesture(danceStateRef.current, 'none', 'shy', 1.4);
      invalidate();
      getProps().onPetInteract('drag_end');
    } else if (performance.now() - completed.time < 400) {
      const props = getProps();
      if (completed.ctrl || e.ctrlKey) {
        resetClicks();
        props.onPetInteract('ctrl_click');
      } else if (completed.modified || e.shiftKey || e.altKey || e.metaKey) {
        resetClicks();
        props.onPetInteract(completed.region);
      } else {
        window.clearTimeout(clickTimer);
        if (clicks.add(completed.region, performance.now())) {
          bridge.setConcertMode(true);
        } else {
          clickTimer = window.setTimeout(() => {
            const current = getProps();
            if (current.ecoMode || current.concertMode) {
              resetClicks();
              return;
            }
            for (const interaction of clicks.finish()) current.onPetInteract(interaction);
          }, PET_CLICK_GAP_MS);
        }
      }
    } else {
      resetClicks();
    }
    updateCursor();
  };

  const onWheel = (e: WheelEvent) => {
    const props = getProps();
    if (!e.altKey || props.concertMode) return;
    if (!hitAt(e.clientX, e.clientY)) return;
    e.preventDefault();
    props.onScaleWheel(e.deltaY < 0 ? 0.08 : -0.08);
  };

  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    if (getProps().concertMode) return;
    resetClicks();
    if (hitAt(event.clientX, event.clientY)) bridge.showMenu();
  };

  const onWindowBlur = () => {
    if (press || dragMoved) {
      cancelPress();
      updateCursor();
      invalidate();
    }
  };

  const unsubscribeCursor = bridge.onCursor((point) => {
    cursor = point;
    const prevX = pointerNdc.x;
    const prevY = pointerNdc.y;
    updateCursor();
    if (prevX !== pointerNdc.x || prevY !== pointerNdc.y) invalidate();
  });

  domEl.addEventListener('pointerdown', onPointerDown);
  domEl.addEventListener('pointermove', onPointerMove);
  domEl.addEventListener('pointerup', finishPress);
  domEl.addEventListener('pointercancel', finishPress);
  domEl.addEventListener('lostpointercapture', finishPress);
  domEl.addEventListener('wheel', onWheel, { passive: false });
  domEl.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('blur', onWindowBlur);

  return {
    getPointerNdc: () => pointerNdc,
    isDragging: () => dragMoved,
    hasCursor: () => cursor !== null,
    getLastCursorUpdate: () => lastCursorUpdate,
    markHitboxesDirty: () => { hitboxesDirty = true; },
    refreshRect,
    updateCursor,
    cancelPress,
    resetForConcert(active: boolean) {
      if (active) {
        cancelPress();
        cursor = null;
        pointerNdc.x = pointerNdc.y = 0;
        domEl.style.cursor = '';
      } else {
        interactive = null;
      }
    },
    dispose() {
      domEl.removeEventListener('pointerdown', onPointerDown);
      domEl.removeEventListener('pointermove', onPointerMove);
      domEl.removeEventListener('pointerup', finishPress);
      domEl.removeEventListener('pointercancel', finishPress);
      domEl.removeEventListener('lostpointercapture', finishPress);
      domEl.removeEventListener('wheel', onWheel);
      domEl.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('blur', onWindowBlur);
      unsubscribeCursor();
      resetClicks();
      bridge.endDrag(false);
      bridge.setInteractive(false);
    },
  };
}
