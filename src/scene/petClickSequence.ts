import type { PetInteraction, PetRegion } from './avatarHitboxes';

export const PET_CLICK_GAP_MS = 340;
const CONCERT_CLICK_COUNT = 10;

export function createPetClickSequence() {
  let count = 0;
  let lastClickAt = -Infinity;
  let firstRegion: PetRegion | undefined;
  let lastRegion: PetRegion | undefined;

  function reset() {
    count = 0;
    lastClickAt = -Infinity;
    firstRegion = undefined;
    lastRegion = undefined;
  }

  return {
    add(region: PetRegion, at: number): boolean {
      if (at - lastClickAt >= PET_CLICK_GAP_MS) reset();
      firstRegion ??= region;
      lastRegion = region;
      lastClickAt = at;
      count += 1;
      if (count < CONCERT_CLICK_COUNT) return false;
      reset();
      return true;
    },
    finish(): PetInteraction[] {
      const interactions: PetInteraction[] = [];
      if (count === 2 && firstRegion === lastRegion) {
        interactions.push('double_click');
      } else {
        if (count === 2 && firstRegion) interactions.push(firstRegion);
        if (lastRegion) interactions.push(lastRegion);
      }
      reset();
      return interactions;
    },
    reset,
  };
}
