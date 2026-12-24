/**
 * HandPoses — Expressive 30-finger pose preset engine supporting both VRM humanoid
 * finger bones and arbitrary GLB/Mixamo/MMD finger naming conventions.
 *
 * CALLING SPEC:
 *   HAND_POSE_IDS: readonly HandPoseId[]
 *   resolveActionHandPoses(action: ActionType, emotion: EmotionType) -> { left: HandPoseId; right: HandPoseId }
 *   createHandPoseRig(options: { vrm?, skeletons?, leftHand?, rightHand?, swapArms? }) -> HandPoseRig | undefined
 *     rig.apply(leftPose: HandPoseId, rightPose: HandPoseId, dt: number) -> void
 *     rig.fingerCount: number
 *   Side effects: Smoothly slerps finger bone local quaternions relative to rest orientation.
 */
import * as THREE from 'three';
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import type { ActionType, EmotionType } from '../types/terpsi';

export type HandPoseId =
  | 'relaxed'
  | 'open'
  | 'fist'
  | 'peace'
  | 'point'
  | 'heart'
  | 'cat_paw'
  | 'wave'
  | 'rock'
  | 'pinch';

export const HAND_POSE_IDS = [
  'relaxed', 'open', 'fist', 'peace', 'point', 'heart', 'cat_paw', 'wave', 'rock', 'pinch',
] as const;

type Side = 'left' | 'right';
type Finger = 'thumb' | 'index' | 'middle' | 'ring' | 'little';
type Segment = 'proximal' | 'intermediate' | 'distal';

/** [proximalCurl, intermediateCurl, distalCurl, splay] in radians (0 = straight, + = curled inward). */
type FingerSpec = readonly [number, number, number, number];
type HandSpec = Record<Finger, FingerSpec>;

const HAND_PRESETS: Record<HandPoseId, HandSpec> = {
  relaxed: {
    thumb: [0.16, 0.14, 0.1, 0.08],
    index: [0.22, 0.24, 0.16, 0.02],
    middle: [0.28, 0.3, 0.2, 0],
    ring: [0.34, 0.36, 0.24, -0.02],
    little: [0.4, 0.4, 0.28, -0.04],
  },
  open: {
    thumb: [-0.08, 0.02, 0, 0.22],
    index: [-0.04, 0.02, 0.02, 0.14],
    middle: [-0.04, 0.02, 0.02, 0.02],
    ring: [-0.02, 0.04, 0.02, -0.08],
    little: [0, 0.06, 0.04, -0.18],
  },
  wave: {
    thumb: [0.04, 0.06, 0.04, 0.16],
    index: [0.04, 0.06, 0.04, 0.1],
    middle: [0.05, 0.07, 0.04, 0.02],
    ring: [0.06, 0.08, 0.05, -0.06],
    little: [0.08, 0.1, 0.06, -0.14],
  },
  fist: {
    thumb: [0.55, 0.65, 0.45, -0.18],
    index: [1.32, 1.4, 0.95, 0],
    middle: [1.36, 1.45, 0.98, 0],
    ring: [1.38, 1.45, 0.98, 0],
    little: [1.4, 1.45, 0.98, 0],
  },
  peace: {
    thumb: [0.55, 0.68, 0.45, -0.22],
    index: [0.02, 0.04, 0.02, 0.18],
    middle: [0.02, 0.04, 0.02, -0.14],
    ring: [1.34, 1.42, 0.95, 0],
    little: [1.38, 1.44, 0.96, 0],
  },
  point: {
    thumb: [0.48, 0.58, 0.36, -0.16],
    index: [-0.02, 0.02, 0.02, 0.02],
    middle: [1.32, 1.4, 0.92, 0],
    ring: [1.36, 1.42, 0.94, 0],
    little: [1.38, 1.44, 0.95, 0],
  },
  heart: {
    thumb: [0.36, 0.42, 0.25, 0.04],
    index: [0.68, 0.82, 0.62, 0.04],
    middle: [0.74, 0.86, 0.66, 0],
    ring: [0.8, 0.9, 0.68, -0.02],
    little: [0.86, 0.92, 0.7, -0.04],
  },
  cat_paw: {
    thumb: [0.46, 0.54, 0.42, -0.1],
    index: [0.92, 1.15, 0.88, 0.06],
    middle: [0.96, 1.18, 0.9, 0],
    ring: [1.0, 1.2, 0.92, -0.04],
    little: [1.04, 1.22, 0.94, -0.08],
  },
  rock: {
    thumb: [0.22, 0.26, 0.14, 0.24],
    index: [-0.02, 0.03, 0.02, 0.12],
    middle: [1.35, 1.42, 0.95, 0],
    ring: [1.36, 1.42, 0.95, 0],
    little: [-0.02, 0.04, 0.02, -0.14],
  },
  pinch: {
    thumb: [0.42, 0.48, 0.38, -0.08],
    index: [0.68, 0.78, 0.56, 0.02],
    middle: [0.35, 0.38, 0.22, 0],
    ring: [0.42, 0.44, 0.26, -0.02],
    little: [0.48, 0.48, 0.28, -0.04],
  },
};

const FINGERS: readonly Finger[] = ['thumb', 'index', 'middle', 'ring', 'little'];
const SEGMENTS: readonly Segment[] = ['proximal', 'intermediate', 'distal'];

const FINGER_ALIASES: Record<Finger, readonly string[]> = {
  thumb: ['thumb', 'pollex', 'fthumb', '親指'],
  index: ['index', 'findex', 'pointer', '人指', '人差指', '人差し指'],
  middle: ['middle', 'fmiddle', 'mid', '中指'],
  ring: ['ring', 'fring', '薬指'],
  little: ['little', 'pinky', 'flittle', 'fpinky', '小指'],
};

const VRM_FINGER_NAME: Record<Side, Record<Finger, readonly [VRMHumanBoneName, VRMHumanBoneName, VRMHumanBoneName]>> = {
  left: {
    thumb: ['leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal'],
    index: ['leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal'],
    middle: ['leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal'],
    ring: ['leftRingProximal', 'leftRingIntermediate', 'leftRingDistal'],
    little: ['leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal'],
  },
  right: {
    thumb: ['rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal'],
    index: ['rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal'],
    middle: ['rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal'],
    ring: ['rightRingProximal', 'rightRingIntermediate', 'rightRingDistal'],
    little: ['rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal'],
  },
};

interface FingerBinding {
  side: Side;
  finger: Finger;
  segmentIndex: 0 | 1 | 2;
  node: THREE.Object3D;
  rest: THREE.Quaternion;
  target: THREE.Quaternion;
  curlAxis: THREE.Vector3;
  splayAxis: THREE.Vector3;
}

export interface HandPoseRig {
  fingerCount: number;
  apply: (leftPose: HandPoseId, rightPose: HandPoseId, dt: number) => void;
}

const _qCurl = new THREE.Quaternion();
const _qSplay = new THREE.Quaternion();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vPalm = new THREE.Vector3();

function isDescendant(node: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  for (let p = node.parent; p; p = p.parent) {
    if (p === ancestor) return true;
  }
  return false;
}

const BIPED_FINGER_ORDER: readonly Finger[] = ['thumb', 'index', 'middle', 'ring', 'little'];

function matchBipedFinger(raw: string): { finger: Finger; seg: number } | null {
  // Matches 3dsMax Biped naming: Bip001-L-Finger0, Bip001-L-Finger01, Bip001-L-Finger02 (skips _end tips)
  const cleaned = raw.toLowerCase().replace(/(?:[_.-]\d+)+$/, '');
  if (/(?:^|[_.-])end$/.test(cleaned)) return null;
  const m = cleaned.match(/finger([0-4])([123])?$/);
  if (!m) return null;
  const fingerIdx = Number(m[1]);
  const seg = Number(m[2] ?? 0);
  return { finger: BIPED_FINGER_ORDER[fingerIdx], seg };
}

function normalizeBoneKey(raw: string): string {
  return raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replace(/(?:[_.-]\d{2,})?$/, (suffix) => (/^[_.-]0?[1-4]$/.test(suffix) ? suffix : ''))
    .replace(/^(?:bip\d+|mixamorig\d*)/, '')
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, '');
}

function detectSegmentIndex(name: string, finger: Finger, depthFromHand: number): 0 | 1 | 2 | null {
  // MMD thumb chains can start at 0, while the other digits start at 1.
  if (finger === 'thumb' && name.includes('親指') && depthFromHand >= 1 && depthFromHand <= 3) {
    return (depthFromHand - 1) as 0 | 1 | 2;
  }
  const withoutFinger = name
    .replace(new RegExp(FINGER_ALIASES[finger].join('|'), 'g'), '')
    .replace(/[lr]$/, '');
  if (/distal|end|tip|0?3$/.test(withoutFinger)) return 2;
  if (/intermediate|middle|mid|0?2$/.test(withoutFinger)) return 1;
  if (/proximal|metacarpal|base|0?1$/.test(withoutFinger)) return 0;
  if (depthFromHand >= 1 && depthFromHand <= 3) return (depthFromHand - 1) as 0 | 1 | 2;
  return null;
}

function depthUnder(node: THREE.Object3D, ancestor: THREE.Object3D): number {
  let depth = 0;
  for (let p = node.parent; p; p = p.parent) {
    depth++;
    if (p === ancestor) return depth;
  }
  return -1;
}

function computeLocalAxes(node: THREE.Object3D, side: Side, finger: Finger, handNode?: THREE.Object3D) {
  // Compute curl axis in bone local space from world-space anatomical direction (robust across T-pose, A-pose, VRM, Mixamo)
  const worldQuat = node.getWorldQuaternion(new THREE.Quaternion());
  const invWorld = worldQuat.clone().invert();
  const sign = side === 'left' ? 1 : -1;

  // Approximate bone pointing direction toward its child or away from hand
  const child = node.children.find((c) => (c as THREE.Bone).isBone) ?? node.children[0];
  let fingerDirWorld: THREE.Vector3;
  if (child) {
    node.getWorldPosition(_vA);
    child.getWorldPosition(_vB);
    fingerDirWorld = _vB.sub(_vA);
  } else if (handNode) {
    handNode.getWorldPosition(_vA);
    node.getWorldPosition(_vB);
    fingerDirWorld = _vB.sub(_vA);
  } else {
    fingerDirWorld = new THREE.Vector3(sign, 0, 0);
  }
  if (fingerDirWorld.lengthSq() < 1e-6) fingerDirWorld.set(sign, 0, 0);
  else fingerDirWorld.normalize();

  // Palm inward direction in character facing +Z rest pose:
  // If fingers point horizontally outward (T-pose), palm faces down (-Y) or slightly forward (+Z).
  // If fingers point mostly downward (A-pose), palm faces inward toward body (-sign, 0, 0).
  if (Math.abs(fingerDirWorld.y) > 0.65) {
    _vPalm.set(-sign, 0, 0.25).normalize();
  } else {
    _vPalm.set(0, -1, 0.2).normalize();
  }
  if (finger === 'thumb') {
    _vPalm.set(-sign * 0.45, -0.55, 0.7).normalize();
  }

  // Curl axis = fingerDir x palmNormal (right-hand rule rotates fingerDir toward palmNormal)
  const curlWorld = new THREE.Vector3().crossVectors(fingerDirWorld, _vPalm);
  if (curlWorld.lengthSq() < 1e-6) curlWorld.set(0, 0, sign);
  else curlWorld.normalize();

  const splayWorld = new THREE.Vector3().crossVectors(curlWorld, fingerDirWorld).normalize();
  return {
    curlAxis: curlWorld.applyQuaternion(invWorld).normalize(),
    splayAxis: splayWorld.applyQuaternion(invWorld).normalize(),
  };
}

export function createHandPoseRig(options: {
  vrm?: VRM;
  skeletons?: ReadonlySet<THREE.Skeleton>;
  leftHand?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  swapArms?: boolean;
}): HandPoseRig | undefined {
  const { vrm, skeletons, leftHand, rightHand, swapArms = false } = options;
  const bindings: FingerBinding[] = [];
  const used = new Set<THREE.Object3D>();

  const register = (side: Side, finger: Finger, segmentIndex: 0 | 1 | 2, node: THREE.Object3D, handNode?: THREE.Object3D) => {
    if (used.has(node)) return;
    used.add(node);
    const { curlAxis, splayAxis } = computeLocalAxes(node, side, finger, handNode);
    bindings.push({
      side,
      finger,
      segmentIndex,
      node,
      rest: node.quaternion.clone(),
      target: new THREE.Quaternion(),
      curlAxis,
      splayAxis,
    });
  };

  if (vrm) {
    for (const side of ['left', 'right'] as const) {
      const targetSide: Side = swapArms ? (side === 'left' ? 'right' : 'left') : side;
      const handNode = targetSide === 'left' ? leftHand : rightHand;
      for (const finger of FINGERS) {
        const names = VRM_FINGER_NAME[side][finger];
        for (let seg = 0; seg < 3; seg++) {
          const node = vrm.humanoid.getNormalizedBoneNode(names[seg]);
          if (node) register(targetSide, finger, seg as 0 | 1 | 2, node, handNode);
        }
      }
    }
  } else if (skeletons && (leftHand || rightHand)) {
    const handEntries: Array<{ side: Side; hand: THREE.Object3D }> = [];
    if (leftHand) handEntries.push({ side: 'left', hand: leftHand });
    if (rightHand) handEntries.push({ side: 'right', hand: rightHand });

    const allBones = new Set<THREE.Bone>();
    for (const skeleton of skeletons) {
      for (const bone of skeleton.bones) allBones.add(bone);
    }

    for (const { side, hand } of handEntries) {
      const byFinger = new Map<Finger, Map<number, THREE.Object3D>>();
      for (const bone of allBones) {
        if (!isDescendant(bone, hand)) continue;
        const raw = typeof bone.userData.name === 'string' ? bone.userData.name : bone.name;
        const biped = matchBipedFinger(raw);
        let matchedFinger: Finger | undefined = biped?.finger;
        let seg = biped?.seg ?? null;
        if (!matchedFinger) {
          const key = normalizeBoneKey(raw);
          for (const finger of FINGERS) {
            if (FINGER_ALIASES[finger].some((alias) => key.includes(alias))) {
              matchedFinger = finger;
              break;
            }
          }
          if (!matchedFinger) continue;
          seg = detectSegmentIndex(key, matchedFinger, depthUnder(bone, hand));
        }
        if (seg === null) continue;
        const map = byFinger.get(matchedFinger) ?? new Map<number, THREE.Object3D>();
        if (!map.has(seg)) map.set(seg, bone);
        byFinger.set(matchedFinger, map);
      }

      for (const [finger, segMap] of byFinger) {
        // Four-part Biped chains include a metacarpal in the palm. Only
        // curl the three phalanges, keeping the palm stable.
        const offset = segMap.size === 4 && segMap.has(3) ? 1 : 0;
        for (let seg = 0; seg < 3; seg++) {
          const node = segMap.get(seg + offset);
          if (node) register(side, finger, seg as 0 | 1 | 2, node, hand);
        }
      }
    }
  }

  if (bindings.length === 0) return undefined;

  let lastLeft: HandPoseId | undefined;
  let lastRight: HandPoseId | undefined;
  return {
    fingerCount: bindings.length,
    apply(leftPose: HandPoseId, rightPose: HandPoseId, dt: number) {
      const alpha = 1 - Math.exp(-16 * Math.max(0, Math.min(dt, 0.1)));
      // Targets depend only on the bind pose and preset. Keep blending every frame,
      // including when returning from a native clip that moved the same fingers.
      if (leftPose !== lastLeft || rightPose !== lastRight) {
        const leftSpec = HAND_PRESETS[leftPose] ?? HAND_PRESETS.relaxed;
        const rightSpec = HAND_PRESETS[rightPose] ?? HAND_PRESETS.relaxed;
        for (const b of bindings) {
          const spec = (b.side === 'left' ? leftSpec : rightSpec)[b.finger];
          const curl = spec[b.segmentIndex];
          const splay = b.segmentIndex === 0 ? spec[3] * (b.side === 'left' ? 1 : -1) : 0;
          b.target.copy(b.rest).multiply(_qCurl.setFromAxisAngle(b.curlAxis, curl));
          if (splay !== 0) b.target.multiply(_qSplay.setFromAxisAngle(b.splayAxis, splay));
        }
        lastLeft = leftPose;
        lastRight = rightPose;
      }
      for (const b of bindings) b.node.quaternion.slerp(b.target, alpha);
    },
  };
}

const ACTION_HAND_MAP: Partial<Record<ActionType, { left: HandPoseId; right: HandPoseId }>> = {
  wave: { left: 'relaxed', right: 'wave' },
  welcome_open: { left: 'open', right: 'open' },
  farewell_wave: { left: 'relaxed', right: 'wave' },
  beckon: { left: 'relaxed', right: 'wave' },
  high_five: { left: 'relaxed', right: 'open' },
  handshake_ready: { left: 'relaxed', right: 'open' },
  blow_kiss: { left: 'relaxed', right: 'open' },
  pray_wish: { left: 'open', right: 'open' },
  victory_v: { left: 'peace', right: 'peace' },
  wink_pose: { left: 'relaxed', right: 'peace' },
  idol_pose: { left: 'peace', right: 'heart' },
  heart_hands: { left: 'heart', right: 'heart' },
  cat_paw: { left: 'cat_paw', right: 'cat_paw' },
  bunny_hop: { left: 'cat_paw', right: 'cat_paw' },
  rock_guitar: { left: 'rock', right: 'pinch' },
  disco_point: { left: 'relaxed', right: 'point' },
  conductor: { left: 'open', right: 'pinch' },
  boxing_jab: { left: 'fist', right: 'fist' },
  cheer: { left: 'fist', right: 'fist' },
  proud_chest: { left: 'fist', right: 'fist' },
  pout_cross: { left: 'fist', right: 'fist' },
  sword_draw: { left: 'fist', right: 'fist' },
  salute: { left: 'relaxed', right: 'open' },
  shy_cover: { left: 'open', right: 'open' },
  peekaboo: { left: 'open', right: 'open' },
  clap: { left: 'open', right: 'open' },
  magic_cast: { left: 'open', right: 'point' },
  sip_tea: { left: 'relaxed', right: 'pinch' },
  whisper_secret: { left: 'relaxed', right: 'open' },
  listen_ear: { left: 'relaxed', right: 'open' },
  dance_locking: { left: 'point', right: 'point' },
  dance_popping: { left: 'fist', right: 'open' },
  dance_combo: { left: 'open', right: 'peace' },
};

export function resolveActionHandPoses(
  action: ActionType,
  emotion: EmotionType,
  overrideLeft?: HandPoseId,
  overrideRight?: HandPoseId,
): { left: HandPoseId; right: HandPoseId } {
  const base = ACTION_HAND_MAP[action]
    ?? (emotion === 'excited' ? { left: 'open', right: 'open' }
      : emotion === 'surprised' ? { left: 'open', right: 'open' }
        : { left: 'relaxed', right: 'relaxed' });
  return {
    left: overrideLeft ?? base.left,
    right: overrideRight ?? base.right,
  };
}
