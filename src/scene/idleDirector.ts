/**
 * IdleDirector — Lifelike organic idle micro-behavior scheduler that overlays subtle
 * weight shifts, curious head tilts, look-arounds, gentle stretches, and hand gestures
 * onto idle breathing so the desktop companion feels alive without hijacking active actions.
 *
 * CALLING SPEC:
 *   createIdleDirectorState() -> IdleDirectorState
 *   stepIdleDirector(state, dt, active: boolean) -> PosePartial | null
 *   Side effects: Mutates provided IdleDirectorState timer/clip fields deterministically.
 */
import type { PosePartial } from './presetActions';

type MicroBehaviorId =
  | 'weight_shift_left'
  | 'weight_shift_right'
  | 'look_around'
  | 'curious_tilt'
  | 'gentle_stretch'
  | 'admire_hand'
  | 'happy_hum';

interface MicroBehaviorSpec {
  id: MicroBehaviorId;
  duration: number;
  evaluate: (u: number, envelope: number) => PosePartial;
}

function smoothEnvelope(u: number): number {
  if (u <= 0 || u >= 1) return 0;
  const edge = 0.22;
  if (u < edge) {
    const t = u / edge;
    return t * t * (3 - 2 * t);
  }
  if (u > 1 - edge) {
    const t = (1 - u) / edge;
    return t * t * (3 - 2 * t);
  }
  return 1;
}

const MICRO_BEHAVIORS: readonly MicroBehaviorSpec[] = [
  {
    id: 'weight_shift_left',
    duration: 4.2,
    evaluate: (_u, e) => ({
      hipsX: -0.045 * e,
      hipsRotZ: 0.055 * e,
      spineRotZ: -0.04 * e,
      chestRotZ: -0.03 * e,
      headRotZ: 0.06 * e,
      leftLegZ: 0.05 * e,
      rightKneeX: 0.14 * e,
      leftArmZ: 0.28 + 0.08 * e,
      rightArmZ: -0.22 + 0.05 * e,
    }),
  },
  {
    id: 'weight_shift_right',
    duration: 4.2,
    evaluate: (_u, e) => ({
      hipsX: 0.045 * e,
      hipsRotZ: -0.055 * e,
      spineRotZ: 0.04 * e,
      chestRotZ: 0.03 * e,
      headRotZ: -0.06 * e,
      rightLegZ: -0.05 * e,
      leftKneeX: 0.14 * e,
      rightArmZ: -0.28 - 0.08 * e,
      leftArmZ: 0.22 - 0.05 * e,
    }),
  },
  {
    id: 'look_around',
    duration: 3.8,
    evaluate: (u, e) => {
      const sweep = Math.sin(u * Math.PI * 2);
      return {
        headRotY: sweep * 0.32 * e,
        headRotZ: sweep * 0.07 * e,
        chestRotY: sweep * 0.08 * e,
        leftShoulderZ: 0.04 * e,
        rightShoulderZ: -0.04 * e,
      };
    },
  },
  {
    id: 'curious_tilt',
    duration: 3.4,
    evaluate: (u, e) => {
      const sway = Math.sin(u * Math.PI);
      return {
        headRotZ: 0.2 * e,
        headRotX: -0.06 * e,
        chestRotZ: 0.05 * e,
        rightArmX: -0.68 * e,
        rightArmZ: -0.34 - 0.12 * sway * e,
        rightForearmX: -1.15 * e,
        rightHandPose: 'pinch',
      };
    },
  },
  {
    id: 'gentle_stretch',
    duration: 3.6,
    evaluate: (u, e) => {
      const arch = Math.sin(u * Math.PI);
      return {
        hipsYOffset: 0.025 * arch * e,
        spineRotX: -0.1 * arch * e,
        chestRotX: -0.08 * arch * e,
        leftShoulderZ: 0.14 * arch * e,
        rightShoulderZ: -0.14 * arch * e,
        leftArmX: -0.45 * e,
        rightArmX: -0.45 * e,
        leftArmZ: 0.22 + 0.65 * arch * e,
        rightArmZ: -0.22 - 0.65 * arch * e,
        leftForearmX: -0.35 * e,
        rightForearmX: -0.35 * e,
        leftHandPose: 'open',
        rightHandPose: 'open',
      };
    },
  },
  {
    id: 'admire_hand',
    duration: 3.5,
    evaluate: (u, e) => {
      const twist = Math.sin(u * Math.PI * 2) * 0.18;
      return {
        headRotX: 0.12 * e,
        headRotY: -0.16 * e,
        leftArmX: -0.78 * e,
        leftArmZ: 0.32 * e,
        leftForearmX: -1.05 * e,
        leftWristZ: twist * e,
        leftHandPose: 'open',
      };
    },
  },
  {
    id: 'happy_hum',
    duration: 3.2,
    evaluate: (u, e) => {
      const bob = Math.sin(u * Math.PI * 4);
      return {
        hipsYOffset: Math.abs(bob) * 0.022 * e,
        headRotZ: bob * 0.11 * e,
        chestRotZ: bob * 0.05 * e,
        leftArmZ: 0.26 + Math.abs(bob) * 0.08 * e,
        rightArmZ: -0.26 - Math.abs(bob) * 0.08 * e,
        leftHandPose: 'relaxed',
        rightHandPose: 'relaxed',
      };
    },
  },
];

export interface IdleDirectorState {
  cooldown: number;
  activeIndex: number;
  elapsed: number;
  lastIndex: number;
}

export function createIdleDirectorState(): IdleDirectorState {
  return {
    cooldown: 5.5,
    activeIndex: -1,
    elapsed: 0,
    lastIndex: -1,
  };
}

export function stepIdleDirector(
  state: IdleDirectorState,
  dt: number,
  eligible: boolean,
  randomFn: () => number = Math.random,
): PosePartial | null {
  if (!eligible) {
    state.activeIndex = -1;
    state.elapsed = 0;
    state.cooldown = Math.min(state.cooldown, 4.5);
    return null;
  }

  const safeDt = Math.max(0, Math.min(dt, 0.1));
  if (state.activeIndex < 0) {
    state.cooldown -= safeDt;
    if (state.cooldown > 0) return null;
    let next = Math.floor(randomFn() * MICRO_BEHAVIORS.length);
    if (next === state.lastIndex) next = (next + 1) % MICRO_BEHAVIORS.length;
    state.activeIndex = next;
    state.lastIndex = next;
    state.elapsed = 0;
  }

  const spec = MICRO_BEHAVIORS[state.activeIndex];
  state.elapsed += safeDt;
  if (state.elapsed >= spec.duration) {
    state.activeIndex = -1;
    state.elapsed = 0;
    state.cooldown = 6.5 + randomFn() * 7.5;
    return null;
  }

  const u = state.elapsed / spec.duration;
  const envelope = smoothEnvelope(u);
  return spec.evaluate(u, envelope);
}
