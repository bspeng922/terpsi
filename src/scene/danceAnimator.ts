import * as THREE from 'three';
import { sampleSpeechViseme, type SpeechVisemeFrame } from '../audio/audioSpeechMeter';
import type { ActionType, AudioAnalysisFrame, DanceRoutine, DanceState, EmotionType } from '../types/terpsi';
import type { HumanoidRig } from './avatarTypes';
import { resolveActionHandPoses } from './handPoses';
import { createIdleDirectorState, stepIdleDirector, type IdleDirectorState } from './idleDirector';
import { getCachedNativeMotion } from './nativeMotion';
import { evaluatePoseKeyframes } from './poseKeyframeEval';
import { ACTION_POSES, danceComboPose, type PoseContext, type PoseFunction, type PosePartial, type PoseTargets } from './presetActions';
import { STREET_ACTION_IDS, type ChoreographyFrame, type ChoreographyStepFrame } from './choreography';

export type { PoseContext, PoseTargets } from './presetActions';
export { ACTION_POSES, PRESET_ACTIONS } from './presetActions';

export interface AnimatorContext {
  phase: number;
  musicBeat: number;
  wasPlaying: boolean;
  actionBeat: number;
  lastAction: ActionType;
  actionRemaining: number;
  walkPhase: number;
  blinkTimer: number;
  isBlinking: boolean;
  lookX: number;
  lookY: number;
  idleDirector: IdleDirectorState;
  wasNativeMotion: boolean;
  poseBuf: PoseTargets;
  choreoFromBuf: PoseTargets;
  choreoToBuf: PoseTargets;
  choreoOutBuf: PoseTargets;
  poseContextBuf: PoseContext;
  actionContextBuf: PoseContext;
}

export function createAnimatorContext(): AnimatorContext {
  return {
    phase: 0,
    musicBeat: 0,
    wasPlaying: false,
    actionBeat: 0,
    lastAction: 'none',
    actionRemaining: 0,
    walkPhase: 0,
    blinkTimer: 2.6,
    isBlinking: false,
    lookX: 0,
    lookY: 0,
    idleDirector: createIdleDirectorState(),
    wasNativeMotion: false,
    poseBuf: basePose(),
    choreoFromBuf: basePose(),
    choreoToBuf: basePose(),
    choreoOutBuf: basePose(),
    poseContextBuf: { p: 0, half: 0, bass: 0, mid: 0, high: 0, energy: 0.1, lookX: 0, lookY: 0 },
    actionContextBuf: { p: 0, half: 0, bass: 0, mid: 0, high: 0, energy: 0.1, lookX: 0, lookY: 0 },
  };
}

/**
 * A single, complete set of joint targets. Dances are expressed as small
 * partial functions over this shape, so adding a routine only means writing
 * the joints that differ from the resting pose.
 */
function basePose(): PoseTargets {
  return {
    hipsYOffset: 0,
    hipsX: 0,
    hipsRotY: 0,
    hipsRotZ: 0,
    spineRotX: 0,
    spineRotY: 0,
    spineRotZ: 0,
    headRotX: 0,
    headRotY: 0,
    headRotZ: 0,
    leftArmX: 0,
    leftArmZ: 0.22,
    leftForearmX: -0.2,
    rightArmX: 0,
    rightArmZ: -0.22,
    rightForearmX: -0.2,
    leftLegX: 0,
    leftLegZ: 0.035,
    leftKneeX: 0,
    rightLegX: 0,
    rightLegZ: -0.035,
    rightKneeX: 0,
    spinRoot: false,
  };
}

/**
 * Routine registry for the four-stage dance state machine. Adding a choreography
 * is data-only: append a `DanceRoutine` union member and a function here.
 */
export const ROUTINE_POSES: Record<DanceRoutine, PoseFunction> = {
  groove_combo: danceComboPose,
  idle_breathe: ({ p, lookX, lookY }) => ({
    hipsYOffset: Math.sin(p * 0.9) * 0.014,
    spineRotX: Math.sin(p * 0.9) * 0.025,
    spineRotZ: Math.sin(p * 0.45) * 0.03,
    headRotY: lookX * 0.34,
    headRotX: -lookY * 0.2,
    headRotZ: Math.sin(p * 0.45) * 0.045,
    leftArmZ: 0.2 + Math.sin(p * 0.9) * 0.035,
    rightArmZ: -0.2 - Math.sin(p * 0.9) * 0.035,
    leftForearmX: -0.22,
    rightForearmX: -0.22,
  }),

  intro_headset: ({ p }) => ({
    hipsYOffset: Math.abs(Math.sin(p)) * 0.055,
    headRotZ: -0.12,
    headRotY: 0.14,
    rightArmX: -0.85,
    rightArmZ: -1.1,
    rightForearmX: -1.25,
    leftArmZ: 0.5,
    leftForearmX: -0.4,
  }),

  groove_sway: ({ p, half, bass, mid }) => {
    const bounce = Math.abs(Math.sin(p));
    return {
      hipsYOffset: -bounce * (0.04 + bass * 0.035),
      hipsX: Math.sin(half) * 0.08,
      hipsRotZ: Math.sin(half) * 0.085,
      hipsRotY: Math.cos(half) * 0.15,
      spineRotZ: -Math.sin(half) * 0.075,
      headRotX: bounce * (0.09 + bass * 0.1),
      headRotZ: Math.sin(half) * 0.11,
      leftArmX: Math.sin(half) * 0.52,
      rightArmX: -Math.sin(half) * 0.52,
      leftArmZ: 0.4 + mid * 0.22,
      rightArmZ: -0.4 - mid * 0.22,
      leftForearmX: -0.7 - Math.abs(Math.sin(p)) * 0.22,
      rightForearmX: -0.7 - Math.abs(Math.cos(p)) * 0.22,
      leftLegX: Math.sin(half) * 0.16,
      rightLegX: -Math.sin(half) * 0.16,
      leftKneeX: bounce * 0.26,
      rightKneeX: bounce * 0.26,
    };
  },

  groove_step: ({ p, half, bass }) => {
    const step = Math.sin(half);
    const bounce = Math.abs(Math.sin(p));
    return {
      hipsYOffset: -bounce * (0.05 + bass * 0.035),
      hipsX: step * 0.11,
      hipsRotY: step * 0.22,
      spineRotY: -step * 0.16,
      headRotX: bounce * 0.12,
      headRotY: -step * 0.14,
      leftArmZ: 0.62 + Math.max(0, step) * 0.8,
      rightArmZ: -0.62 - Math.max(0, -step) * 0.8,
      leftForearmX: -0.8,
      rightForearmX: -0.8,
      leftLegZ: 0.06 + Math.max(0, step) * 0.18,
      rightLegZ: -0.06 - Math.max(0, -step) * 0.18,
      leftKneeX: bounce * 0.32,
      rightKneeX: bounce * 0.32,
    };
  },

  chorus_idol: ({ p, half, bass }) => {
    const bounce = Math.abs(Math.sin(p));
    const sway = Math.sin(half);
    return {
      hipsYOffset: (bounce - 0.35) * (0.1 + bass * 0.055),
      hipsX: sway * 0.12,
      hipsRotY: sway * 0.3,
      hipsRotZ: sway * 0.12,
      spineRotZ: -sway * 0.14,
      spineRotX: -0.05 + bounce * 0.09,
      headRotX: bounce * 0.13,
      headRotZ: -sway * 0.17,
      leftArmZ: 1.4 + Math.sin(p) * 1.0,
      rightArmZ: -1.4 + Math.sin(p) * 1.0,
      leftArmX: Math.cos(half) * 0.52,
      rightArmX: -Math.cos(half) * 0.52,
      leftForearmX: -0.5 - Math.max(0, Math.cos(p)) * 0.6,
      rightForearmX: -0.5 - Math.max(0, -Math.cos(p)) * 0.6,
      leftLegX: Math.sin(p) * 0.35,
      rightLegX: -Math.sin(p) * 0.35,
      leftKneeX: Math.max(0.1, Math.cos(p) * 0.5 + 0.2),
      rightKneeX: Math.max(0.1, -Math.cos(p) * 0.5 + 0.2),
    };
  },

  chorus_funk: ({ p, half, bass }) => {
    const beat = Math.sin(p);
    const sway = Math.sin(half);
    const pop = Math.pow(Math.abs(Math.sin(p)), 1.6);
    return {
      hipsYOffset: -pop * (0.075 + bass * 0.045),
      hipsX: sway * 0.13,
      hipsRotY: beat * 0.34,
      spineRotY: -beat * 0.24,
      spineRotZ: sway * 0.15,
      headRotY: beat * 0.19,
      headRotX: pop * 0.15,
      leftArmX: -0.7 + beat * 0.55,
      rightArmX: -0.7 - beat * 0.55,
      leftArmZ: 0.85 + Math.abs(sway) * 0.65,
      rightArmZ: -0.85 - Math.abs(sway) * 0.65,
      leftForearmX: -1.0 + beat * 0.42,
      rightForearmX: -1.0 - beat * 0.42,
      leftLegZ: 0.12 + Math.max(0, sway) * 0.2,
      rightLegZ: -0.12 - Math.max(0, -sway) * 0.2,
      leftKneeX: pop * 0.42,
      rightKneeX: pop * 0.42,
    };
  },

  chorus_spin: ({ p, half }) => {
    const bounce = Math.abs(Math.sin(p));
    const sway = Math.sin(half);
    return {
      hipsYOffset: bounce * 0.08,
      hipsX: sway * 0.11,
      hipsRotY: sway * 0.58,
      spineRotY: -sway * 0.23,
      spineRotX: -0.06,
      headRotY: -sway * 0.32,
      headRotZ: sway * 0.15,
      leftArmZ: 2.0 + Math.sin(p) * 0.4,
      rightArmZ: -2.0 - Math.sin(p) * 0.4,
      leftArmX: Math.cos(half) * 0.32,
      rightArmX: -Math.cos(half) * 0.34,
      leftForearmX: -0.4,
      rightForearmX: -0.4,
      leftLegX: Math.sin(p) * 0.26,
      rightLegX: -Math.sin(p) * 0.26,
      leftKneeX: 0.22 + bounce * 0.24,
      rightKneeX: 0.22 + bounce * 0.24,
    };
  },

  outro_bow: () => ({
    hipsYOffset: -0.04,
    spineRotX: 0.3,
    headRotX: 0.11,
    leftArmX: -0.6,
    leftArmZ: 0.32,
    leftForearmX: -1.0,
    rightArmZ: -1.0,
    rightForearmX: -0.22,
    leftKneeX: 0.16,
    rightKneeX: 0.16,
  }),
};

type NumericPoseJoint = Exclude<keyof PoseTargets, 'spinRoot' | 'rootYaw' | 'leftHandPose' | 'rightHandPose'>;

const NUMERIC_POSE_KEYS: readonly NumericPoseJoint[] = [
  'hipsYOffset', 'hipsX', 'hipsRotY', 'hipsRotZ',
  'spineRotX', 'spineRotY', 'spineRotZ',
  'chestRotX', 'chestRotY', 'chestRotZ',
  'headRotX', 'headRotY', 'headRotZ',
  'leftShoulderZ', 'rightShoulderZ',
  'leftArmX', 'leftArmY', 'leftArmZ', 'leftForearmX', 'leftForearmY',
  'rightArmX', 'rightArmY', 'rightArmZ', 'rightForearmX', 'rightForearmY',
  'leftLegX', 'leftLegZ', 'leftKneeX', 'rightLegX', 'rightLegZ', 'rightKneeX',
  'leftWristZ', 'rightWristZ', 'leftAnkleX', 'rightAnkleX',
];

function resetPose(target: PoseTargets): PoseTargets {
  target.hipsYOffset = 0;
  target.hipsX = 0;
  target.hipsRotY = 0;
  target.hipsRotZ = 0;
  target.spineRotX = 0;
  target.spineRotY = 0;
  target.spineRotZ = 0;
  target.chestRotX = undefined;
  target.chestRotY = undefined;
  target.chestRotZ = undefined;
  target.headRotX = 0;
  target.headRotY = 0;
  target.headRotZ = 0;
  target.leftShoulderZ = undefined;
  target.rightShoulderZ = undefined;
  target.leftArmX = 0;
  target.leftArmY = undefined;
  target.leftArmZ = 0.22;
  target.leftForearmX = -0.2;
  target.leftForearmY = undefined;
  target.rightArmX = 0;
  target.rightArmY = undefined;
  target.rightArmZ = -0.22;
  target.rightForearmX = -0.2;
  target.rightForearmY = undefined;
  target.leftLegX = 0;
  target.leftLegZ = 0.035;
  target.leftKneeX = 0;
  target.rightLegX = 0;
  target.rightLegZ = -0.035;
  target.rightKneeX = 0;
  target.leftWristZ = undefined;
  target.rightWristZ = undefined;
  target.leftAnkleX = undefined;
  target.rightAnkleX = undefined;
  target.leftHandPose = undefined;
  target.rightHandPose = undefined;
  target.rootYaw = undefined;
  target.spinRoot = false;
  return target;
}

function assignPosePartial(target: PoseTargets, partial: PosePartial): PoseTargets {
  return Object.assign(target, partial);
}

function choreographyPose(
  frame: ChoreographyFrame,
  context: PoseContext,
  fallback: PoseTargets,
  ctx: AnimatorContext,
): { pose: PoseTargets; emotion?: EmotionType } {
  function poseFor(step: ChoreographyStepFrame | null, buf: PoseTargets): { pose: PoseTargets; emotion?: EmotionType } {
    if (step?.clip?.poseKeyframes?.length) {
      const normTime = step.clip.duration > 0 ? step.time / step.clip.duration : 0;
      const evaluated = evaluatePoseKeyframes(step.clip.poseKeyframes, normTime);
      return { pose: assignPosePartial(resetPose(buf), evaluated.pose), emotion: evaluated.emotion };
    }
    if (!step?.action) return { pose: fallback };
    const phase = step.beat * Math.PI * 2;
    const stepCtx = ctx.actionContextBuf;
    stepCtx.p = phase;
    stepCtx.half = phase * 0.5;
    stepCtx.bass = context.bass;
    stepCtx.mid = context.mid;
    stepCtx.high = context.high;
    stepCtx.energy = context.energy;
    stepCtx.lookX = context.lookX;
    stepCtx.lookY = context.lookY;
    return { pose: assignPosePartial(resetPose(buf), ACTION_POSES[step.action](stepCtx)) };
  }
  const fromData = poseFor(frame.from, ctx.choreoFromBuf);
  if (!frame.blend) return fromData;
  const toData = poseFor(frame.to, ctx.choreoToBuf);
  const from = fromData.pose;
  const to = toData.pose;
  const result = ctx.choreoOutBuf;
  for (let i = 0; i < NUMERIC_POSE_KEYS.length; i++) {
    const joint = NUMERIC_POSE_KEYS[i];
    const a = from[joint];
    const b = to[joint];
    if (a === undefined && b === undefined) {
      result[joint] = undefined as never;
    } else {
      result[joint] = THREE.MathUtils.lerp(a ?? 0, b ?? 0, frame.blend);
    }
  }
  result.leftHandPose = frame.blend < 0.5 ? from.leftHandPose : to.leftHandPose;
  result.rightHandPose = frame.blend < 0.5 ? from.rightHandPose : to.rightHandPose;
  if (from.rootYaw !== undefined || to.rootYaw !== undefined) {
    const start = from.rootYaw ?? 0;
    const end = to.rootYaw ?? 0;
    result.rootYaw = start + Math.atan2(Math.sin(end - start), Math.cos(end - start)) * frame.blend;
  } else {
    result.rootYaw = undefined;
  }
  result.spinRoot = frame.blend < 0.5 ? from.spinRoot : to.spinRoot;
  const emotion = frame.blend < 0.5 ? (fromData.emotion ?? toData.emotion) : (toData.emotion ?? fromData.emotion);
  return { pose: result, emotion };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.damp(current, target, lambda, dt);
}

function applyFace(
  rig: HumanoidRig,
  emotion: EmotionType,
  isBlinking: boolean,
  bass: number,
  lookX: number,
  lookY: number,
  viseme: SpeechVisemeFrame,
  dt: number,
): void {
  const { face, vrm } = rig;
  const speechAmp = viseme.active ? viseme.amplitude : 0;

  if (vrm?.expressionManager) {
    const blend = (name: string, target: number, lambda = 16) => {
      const current = vrm.expressionManager!.getValue(name) ?? 0;
      vrm.expressionManager!.setValue(name, damp(current, target, lambda, dt));
    };
    blend('happy', emotion === 'happy' || emotion === 'excited' ? 0.85 : 0);
    blend('surprised', emotion === 'surprised' ? 0.8 : 0);
    blend('relaxed', emotion === 'shy' || emotion === 'sleepy' ? 0.75 : 0);
    const wink = emotion === 'wink';
    blend('blink', !wink && (isBlinking || emotion === 'sleepy' || emotion === 'shy') ? 1 : 0, 26);
    blend('blinkRight', wink ? 1 : 0, 26);
    blend('aa', speechAmp > 0.04 ? viseme.aa : (emotion === 'excited' || emotion === 'surprised' ? 0.5 : 0), 24);
    blend('ih', speechAmp > 0.04 ? viseme.ih : 0, 24);
    blend('ou', speechAmp > 0.04 ? viseme.ou : 0, 24);
    blend('ee', speechAmp > 0.04 ? viseme.ee : 0, 24);
    blend('oh', speechAmp > 0.04 ? viseme.oh : 0, 24);
    vrm.expressionManager.update();
  }
  if (vrm?.lookAt) {
    vrm.lookAt.yaw = damp(vrm.lookAt.yaw ?? 0, lookX * 14, 10, dt);
    vrm.lookAt.pitch = damp(vrm.lookAt.pitch ?? 0, lookY * 9, 10, dt);
  }

  const eyesClosed = isBlinking || emotion === 'sleepy' || emotion === 'shy';
  const rightWink = emotion === 'wink';

  if (face.leftEye && face.rightEye && face.leftEyeClosed && face.rightEyeClosed) {
    face.leftEye.visible = !eyesClosed;
    face.rightEye.visible = !eyesClosed && !rightWink;
    face.leftEyeClosed.visible = eyesClosed;
    face.rightEyeClosed.visible = eyesClosed || rightWink;
  }

  if (face.leftBrow && face.rightBrow) {
    let browAngle = -0.06;
    if (emotion === 'excited' || emotion === 'surprised') browAngle = 0.14;
    else if (emotion === 'thinking') browAngle = -0.2;
    else if (emotion === 'shy') browAngle = 0.22;
    else if (emotion === 'sleepy') browAngle = -0.1;
    face.leftBrow.rotation.z = damp(face.leftBrow.rotation.z, -browAngle, 10, dt);
    face.rightBrow.rotation.z = damp(face.rightBrow.rotation.z, browAngle, 10, dt);
  }

  if (face.leftBlush && face.rightBlush) {
    const target = emotion === 'shy' ? 0.72 : emotion === 'happy' || emotion === 'excited' ? 0.46 : 0.3;
    const material = face.leftBlush.material as THREE.MeshBasicMaterial;
    material.opacity = damp(material.opacity, target, 8, dt);
  }

  if (face.mouthNeutral && face.mouthSmile && face.mouthOpen) {
    const open = speechAmp > 0.06 || emotion === 'excited' || emotion === 'surprised' || bass > 0.72;
    const smiling = !open && (emotion === 'happy' || emotion === 'shy' || emotion === 'wink');
    face.mouthOpen.visible = open;
    face.mouthSmile.visible = smiling;
    face.mouthNeutral.visible = !open && !smiling;
    if (open) {
      const driver = speechAmp > 0.06 ? speechAmp * 1.15 : THREE.MathUtils.clamp(bass, 0, 1);
      const target = 0.72 + driver * 0.65;
      face.mouthOpen.scale.y = damp(face.mouthOpen.scale.y, target, 22, dt);
    }
  }
}

export function updateAvatarAnimation(
  rig: HumanoidRig,
  dance: DanceState,
  audio: AudioAnalysisFrame,
  ctx: AnimatorContext,
  pointerNdcX: number,
  pointerNdcY: number,
  isDragging: boolean,
  dt: number,
  walkDirection: number | null = null,
  choreography: ChoreographyFrame | null = null,
): void {
  const safeDt = Math.min(dt, 0.08);
  const playing = audio.isPlaying;
  const safeBpm = Number.isFinite(audio.bpm) && audio.bpm > 0 ? audio.bpm : 60;
  const safeBass = Number.isFinite(audio.bass) ? THREE.MathUtils.clamp(audio.bass, 0, 1.5) : 0;
  const safeMid = Number.isFinite(audio.mid) ? THREE.MathUtils.clamp(audio.mid, 0, 1.5) : 0;
  const safeHigh = Number.isFinite(audio.high) ? THREE.MathUtils.clamp(audio.high, 0, 1.5) : 0;

  // Rhythmic phase follows the live tempo with soft PLL phase convergence.
  const tau = Math.PI * 2;
  if (playing) {
    ctx.musicBeat = ctx.wasPlaying ? ctx.musicBeat + dt * safeBpm / 60 : audio.beatPhase;
    if (audio.isBeat) {
      const nearest = Math.round(ctx.musicBeat);
      ctx.musicBeat += (nearest - ctx.musicBeat) * 0.38;
    }
  }
  ctx.wasPlaying = playing;
  ctx.phase = playing ? ctx.musicBeat * tau : ctx.phase + dt * 2.1;
  const actionTempoScale = playing && Number.isFinite(dance.timeScale) ? dance.timeScale : 1;
  if (dance.activeAction !== ctx.lastAction || dance.actionRemaining > ctx.actionRemaining) ctx.actionBeat = 0;
  else ctx.actionBeat += dt * 2 * actionTempoScale;
  ctx.lastAction = dance.activeAction;
  ctx.actionRemaining = dance.actionRemaining;

  // Blink timer.
  ctx.blinkTimer -= safeDt;
  if (ctx.blinkTimer <= 0) {
    if (!ctx.isBlinking) {
      ctx.isBlinking = true;
      ctx.blinkTimer = 0.13;
    } else {
      ctx.isBlinking = false;
      ctx.blinkTimer = 2.2 + Math.random() * 2.8;
    }
  }

  ctx.lookX = damp(ctx.lookX, THREE.MathUtils.clamp(Number.isFinite(pointerNdcX) ? pointerNdcX : 0, -1, 1), 6, safeDt);
  ctx.lookY = damp(ctx.lookY, THREE.MathUtils.clamp(Number.isFinite(pointerNdcY) ? pointerNdcY : 0, -1, 1), 6, safeDt);

  const poseContext = ctx.poseContextBuf;
  poseContext.p = ctx.phase;
  poseContext.half = ctx.phase * 0.5;
  poseContext.bass = safeBass;
  poseContext.mid = safeMid;
  poseContext.high = safeHigh;
  poseContext.energy = playing ? 0.35 + safeBass * 0.7 + safeHigh * 0.3 : 0.1;
  poseContext.lookX = ctx.lookX;
  poseContext.lookY = ctx.lookY;

  let pose = resetPose(ctx.poseBuf);
  if (isDragging) {
    assignPosePartial(pose, ACTION_POSES.drag_dangle(poseContext));
  } else if (dance.activeAction !== 'none' && ACTION_POSES[dance.activeAction]) {
    let actionContext = poseContext;
    if (STREET_ACTION_IDS.includes(dance.activeAction)) {
      actionContext = ctx.actionContextBuf;
      actionContext.p = ctx.actionBeat * tau;
      actionContext.half = poseContext.half;
      actionContext.bass = poseContext.bass;
      actionContext.mid = poseContext.mid;
      actionContext.high = poseContext.high;
      actionContext.energy = poseContext.energy;
      actionContext.lookX = poseContext.lookX;
      actionContext.lookY = poseContext.lookY;
    }
    assignPosePartial(pose, ACTION_POSES[dance.activeAction](actionContext));
  } else if (walkDirection !== null) {
    ctx.walkPhase = (ctx.walkPhase + dt * 1.25 * tau) % tau;
    const step = Math.sin(ctx.walkPhase);
    const lift = Math.cos(ctx.walkPhase);
    pose.hipsYOffset = -0.022 + Math.abs(step) * 0.024;
    pose.spineRotX = 0.07;
    pose.hipsRotY = step * 0.11;
    pose.spineRotY = -step * 0.12;
    pose.leftLegX = step * 0.3;
    pose.rightLegX = -step * 0.3;
    pose.leftKneeX = Math.max(0, lift) * 0.44;
    pose.rightKneeX = Math.max(0, -lift) * 0.44;
    pose.leftArmX = -step * 0.24;
    pose.rightArmX = step * 0.24;
    pose.rootYaw = walkDirection;
  } else {
    ctx.walkPhase = 0;
    assignPosePartial(pose, ROUTINE_POSES[dance.routine](poseContext));
    // Layer subtle organic idle micro-behaviors when peacefully idling
    const idleMicro = stepIdleDirector(
      ctx.idleDirector,
      safeDt,
      dance.routine === 'idle_breathe' && !playing && !choreography,
    );
    if (idleMicro) assignPosePartial(pose, idleMicro);
  }
  if (isDragging || dance.activeAction !== 'none' || walkDirection !== null || playing || choreography) {
    stepIdleDirector(ctx.idleDirector, safeDt, false);
  }
  let choreographyEmotion: EmotionType | undefined;
  if (choreography && !isDragging) {
    const choreoResult = choreographyPose(choreography, poseContext, pose, ctx);
    pose = choreoResult.pose;
    choreographyEmotion = choreoResult.emotion;
  }

  const speed = playing ? 14 : 9;
  const hipsTargetY = rig.baseHipsY + pose.hipsYOffset;

  const fromClip = !isDragging ? choreography?.from?.clip : undefined;
  const toClip = !isDragging ? choreography?.to?.clip : undefined;
  const fromTrackClip = fromClip && fromClip.channels.size > 0 ? fromClip : undefined;
  const toTrackClip = toClip && toClip.channels.size > 0 ? toClip : undefined;
  const nativeUrl = fromClip && fromClip.nativeTarget === rig.id ? fromClip.nativeUrl : undefined;
  const nativeClip = nativeUrl ? getCachedNativeMotion(nativeUrl) : undefined;
  const canUseNative = Boolean(
    nativeClip && rig.nativeMotionRig && (!choreography?.to || choreography.blend < 0.5),
  );

  const activeClip = !isDragging && Boolean(fromTrackClip || toTrackClip);
  const fullClipActive = !isDragging && Boolean(fromTrackClip && (!choreography?.to || toTrackClip));
  let nativeDriven = false;
  let authoredClip: typeof nativeClip;

  if (!isDragging && rig.embeddedMotion?.isPlaying()) {
    rig.motionRig?.apply(null, 0);
    rig.nativeMotionRig?.apply(null, 0, safeDt);
    nativeDriven = rig.embeddedMotion.update(safeDt);
    rig.root.position.x = damp(rig.root.position.x, 0, 18, safeDt);
    rig.root.position.y = damp(rig.root.position.y, 0, 18, safeDt);
    rig.root.position.z = damp(rig.root.position.z, 0, 18, safeDt);
  } else if (canUseNative && nativeClip && rig.nativeMotionRig && choreography?.from) {
    // Full-skeleton 1:1 native playback (body, 30 fingers, corrective Twist, face, authored hair/cloth)
    rig.embeddedMotion?.stop();
    rig.motionRig?.apply(null, 0);
    nativeDriven = rig.nativeMotionRig.apply(nativeClip, choreography.from.time, safeDt);
    if (nativeDriven) authoredClip = nativeClip;
    rig.root.position.x = damp(rig.root.position.x, 0, 18, safeDt);
    rig.root.position.y = damp(rig.root.position.y, 0, 18, safeDt);
    rig.root.position.z = damp(rig.root.position.z, 0, 18, safeDt);
  } else {
    if (rig.embeddedMotion) {
      if (isDragging) rig.embeddedMotion.stop();
      rig.embeddedMotion.update(safeDt);
    }
    if (rig.nativeMotionRig) {
      rig.nativeMotionRig.apply(null, 0, safeDt);
    }
    if (ctx.wasNativeMotion) rig.springPhysics?.reset();
    if (!fullClipActive) {
      if (rig.applyRetargetedPose) {
        rig.applyRetargetedPose(pose, speed, safeDt);
      } else {
        rig.hips.position.y = damp(rig.hips.position.y, hipsTargetY, speed, safeDt);
        rig.hips.position.x = damp(rig.hips.position.x, pose.hipsX, speed, safeDt);

        rig.hips.rotation.y = damp(rig.hips.rotation.y, pose.hipsRotY, speed, safeDt);
        rig.hips.rotation.z = damp(rig.hips.rotation.z, pose.hipsRotZ, speed, safeDt);
        rig.spine.rotation.x = damp(rig.spine.rotation.x, pose.spineRotX, speed, safeDt);
        rig.spine.rotation.y = damp(rig.spine.rotation.y, pose.spineRotY, speed, safeDt);
        rig.spine.rotation.z = damp(rig.spine.rotation.z, pose.spineRotZ, speed, safeDt);
        rig.head.rotation.x = damp(rig.head.rotation.x, pose.headRotX, speed, safeDt);
        rig.head.rotation.y = damp(rig.head.rotation.y, pose.headRotY, speed, safeDt);
        rig.head.rotation.z = damp(rig.head.rotation.z, pose.headRotZ, speed, safeDt);

        rig.leftUpperArm.rotation.x = damp(rig.leftUpperArm.rotation.x, pose.leftArmX, speed, safeDt);
        rig.leftUpperArm.rotation.z = damp(rig.leftUpperArm.rotation.z, -pose.leftArmZ, speed, safeDt);
        rig.leftLowerArm.rotation.x = damp(rig.leftLowerArm.rotation.x, pose.leftForearmX, speed, safeDt);
        rig.rightUpperArm.rotation.x = damp(rig.rightUpperArm.rotation.x, pose.rightArmX, speed, safeDt);
        rig.rightUpperArm.rotation.z = damp(rig.rightUpperArm.rotation.z, -pose.rightArmZ, speed, safeDt);
        rig.rightLowerArm.rotation.x = damp(rig.rightLowerArm.rotation.x, pose.rightForearmX, speed, safeDt);

        rig.leftUpperLeg.rotation.x = damp(rig.leftUpperLeg.rotation.x, pose.leftLegX, speed, safeDt);
        rig.leftUpperLeg.rotation.z = damp(rig.leftUpperLeg.rotation.z, -pose.leftLegZ, speed, safeDt);
        rig.leftLowerLeg.rotation.x = damp(rig.leftLowerLeg.rotation.x, pose.leftKneeX, speed, safeDt);
        rig.rightUpperLeg.rotation.x = damp(rig.rightUpperLeg.rotation.x, pose.rightLegX, speed, safeDt);
        rig.rightUpperLeg.rotation.z = damp(rig.rightUpperLeg.rotation.z, -pose.rightLegZ, speed, safeDt);
        rig.rightLowerLeg.rotation.x = damp(rig.rightLowerLeg.rotation.x, pose.rightKneeX, speed, safeDt);
      }
    }
    rig.motionRig?.apply(activeClip ? choreography : null, safeDt, fullClipActive);
  }
  ctx.wasNativeMotion = nativeDriven;

  // Expressive Finger Pose Layer (yields to native full-skeleton 30-finger tracks)
  if (rig.handRig && !nativeDriven) {
    const hands = activeClip
      ? { left: 'open' as const, right: 'open' as const }
      : resolveActionHandPoses(dance.activeAction, dance.activeEmotion, pose.leftHandPose, pose.rightHandPose);
    rig.handRig.apply(hands.left, hands.right, safeDt);
  }

  // Analytical 2-Bone Foot IK Ground Contact Stabilizer (disabled during drag, mocap clips, spins, or jumps)
  if (rig.footIk) {
    const grounded = !isDragging && !activeClip && !nativeDriven && !pose.spinRoot && pose.hipsYOffset < 0.045;
    rig.footIk.apply(grounded, safeDt);
  }

  // Corrective joints use the final limb pose, including retargeted clips and foot IK.
  if (!nativeDriven || authoredClip) {
    rig.syncLegClothing?.(authoredClip?.rotTracks);
    rig.applyJointCorrectives?.(authoredClip);
  }

  // The combo steers the root through a turn over three beats.
  if (pose.spinRoot) {
    rig.root.rotation.y += safeDt * 7.4;
  } else {
    const target = pose.rootYaw ?? 0;
    const nearest = target + Math.round((rig.root.rotation.y - target) / tau) * tau;
    rig.root.rotation.y = damp(rig.root.rotation.y, nearest, pose.rootYaw === undefined ? 2.6 : 18, safeDt);
  }

  // Universal GLB SpringBone Secondary Physics (yields to authored hair/cloth tracks during native playback)
  if (rig.springPhysics && !nativeDriven) {
    rig.springPhysics.update(safeDt);
  }

  // Secondary motion: hair, skirt, halo, glow trim.
  const energy = poseContext.energy;
  const sway = Math.sin(ctx.phase - 0.6);
  if (rig.hairLeft) {
    rig.hairLeft.rotation.z = damp(rig.hairLeft.rotation.z, -0.05 - sway * 0.15 * energy - pose.hipsRotZ * 1.2, 8, safeDt);
    rig.hairLeft.rotation.x = damp(rig.hairLeft.rotation.x, 0.06 + Math.cos(ctx.phase - 0.5) * 0.1 * energy, 8, safeDt);
  }
  if (rig.hairRight) {
    rig.hairRight.rotation.z = damp(rig.hairRight.rotation.z, 0.05 + sway * 0.15 * energy - pose.hipsRotZ * 1.2, 8, safeDt);
    rig.hairRight.rotation.x = damp(rig.hairRight.rotation.x, 0.06 + Math.cos(ctx.phase - 0.5) * 0.1 * energy, 8, safeDt);
  }
  if (rig.hairBack) {
    rig.hairBack.rotation.x = damp(rig.hairBack.rotation.x, 0.04 + Math.abs(Math.sin(ctx.phase - 0.4)) * 0.2 * energy, 8, safeDt);
  }

  for (let i = 0; i < rig.skirtPanels.length; i++) {
    const panel = rig.skirtPanels[i];
    const flare = 0.2 + (playing ? (0.03 + audio.bass * 0.14) * (0.6 + 0.4 * Math.sin(ctx.phase + i)) : 0.012);
    panel.rotation.x = damp(panel.rotation.x, flare, 10, safeDt);
  }

  if (rig.halo) {
    rig.halo.rotation.z += safeDt * (playing ? 1.1 + audio.bass * 2.2 : 0.3);
    const haloScale = 1 + (playing ? audio.bass * 0.12 : 0);
    rig.halo.scale.setScalar(damp(rig.halo.scale.x, haloScale, 12, safeDt));
  }

  for (const material of rig.glowMaterials) {
    const targetEmissive = playing ? 0.5 + audio.bass * 1.3 + audio.high * 0.35 : 0.3;
    material.emissiveIntensity = damp(material.emissiveIntensity, targetEmissive, 14, safeDt);
  }

  // Eye tracking.
  if (rig.face.leftPupil && rig.face.rightPupil) {
    const px = ctx.lookX * 0.009;
    const py = ctx.lookY * 0.006;
    rig.face.leftPupil.position.x = damp(rig.face.leftPupil.position.x, px, 12, safeDt);
    rig.face.leftPupil.position.y = damp(rig.face.leftPupil.position.y, py, 12, safeDt);
    rig.face.rightPupil.position.x = damp(rig.face.rightPupil.position.x, px, 12, safeDt);
    rig.face.rightPupil.position.y = damp(rig.face.rightPupil.position.y, py, 12, safeDt);
  }

  const viseme = sampleSpeechViseme();
  const effectiveEmotion = choreographyEmotion ?? dance.activeEmotion;
  applyFace(rig, effectiveEmotion, ctx.isBlinking, audio.bass, ctx.lookX, ctx.lookY, viseme, safeDt);
  if (!nativeDriven) {
    rig.applyFacePose?.(effectiveEmotion, ctx.isBlinking, ctx.lookX, ctx.lookY, safeDt, viseme);
  }

  if (rig.vrm) {
    rig.vrm.update(safeDt);
  }
}
