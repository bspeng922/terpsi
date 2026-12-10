import { DiscreteInterpolant, LinearInterpolant, QuaternionLinearInterpolant, type Interpolant } from 'three';
import { PRESET_ACTION_IDS, STREET_ACTIONS, validateSequence } from '../../desktop/motion-format.mjs';
import { getBuiltInMotionContent, getBuiltInMotionMeta, isBuiltInMotionId } from './builtInMotions';
import type { MotionBone, MotionContent, PoseKeyframe, SequenceDraft, SequenceStep } from '../types/motions';
import type { ActionType, AudioAnalysisFrame, BuiltInAvatarId } from '../types/terpsi';

type DanceAction = Exclude<ActionType, 'none'>;
export const STREET_ACTION_IDS = STREET_ACTIONS as readonly DanceAction[];
export const ALL_CHOREOGRAPHY_ACTIONS = PRESET_ACTION_IDS as readonly DanceAction[];
export const STREET_SEQUENCE_ID = 'sequence-street-showcase';
export const STREET_SHOWCASE: SequenceDraft = {
  name: '街舞串烧', bpm: 120, loop: true,
  steps: STREET_ACTION_IDS.slice(0, 4).map((motionId) => ({ motionId, beats: 8, transition: 0.5 })),
};

interface MotionClip {
  duration: number;
  channels: Map<MotionBone | 'lift' | 'rootPos', Interpolant>;
  poseKeyframes?: PoseKeyframe[];
  nativeTarget?: BuiltInAvatarId;
  nativeUrl?: string;
}

export interface ChoreographyStepFrame {
  action?: DanceAction;
  clip?: MotionClip;
  beat: number;
  time: number;
}

export interface ChoreographyFrame {
  from: ChoreographyStepFrame | null;
  to: ChoreographyStepFrame | null;
  blend: number;
  beat: number;
}

export function compileChoreography(sequence: SequenceDraft, contents: ReadonlyMap<string, MotionContent> = new Map()) {
  const validated = validateSequence(
    sequence,
    (id: string) => PRESET_ACTION_IDS.includes(id) || isBuiltInMotionId(id) || contents.has(id),
  );
  let length = 0;
  const clips = new Map<string, MotionClip>();
  const steps = (validated.steps as SequenceStep[]).map((step) => {
    const { motionId, beats, transition } = step;
    let clip = clips.get(motionId);
    const content = contents.get(motionId) ?? getBuiltInMotionContent(motionId);
    if (content && !clip) {
      const channels = new Map<MotionBone | 'lift' | 'rootPos', Interpolant>();
      for (const track of content.tracks) {
        const isPos = track.bone === 'lift' || track.bone === 'rootPos';
        const stride = track.bone === 'lift' ? 1 : track.bone === 'rootPos' ? 3 : 4;
        const Interpolation = track.step ? DiscreteInterpolant : isPos ? LinearInterpolant : QuaternionLinearInterpolant;
        channels.set(track.bone, new Interpolation(Float32Array.from(track.times), Float32Array.from(track.values), stride));
      }
      const meta = getBuiltInMotionMeta(motionId);
      clip = {
        duration: content.duration,
        channels,
        poseKeyframes: content.poseKeyframes,
        nativeTarget: meta?.nativeTarget,
        nativeUrl: meta?.nativeUrl,
      };
      clips.set(motionId, clip);
    }
    const start = length;
    length += beats;
    return { action: clip ? undefined : motionId as DanceAction, clip, start, beats, transition };
  });
  return { frames: steps, length, loop: validated.loop, bpm: validated.bpm };
}

export type CompiledChoreography = ReturnType<typeof compileChoreography>;

export function playChoreography(sequence: CompiledChoreography, syncMusic = true) {
  let elapsed = 0;
  let started = false;
  const { length, loop, frames } = sequence;
  return (audio: AudioAnalysisFrame, dt: number): ChoreographyFrame | null => {
    const live = syncMusic && audio.isPlaying && Number.isFinite(audio.bpm) && audio.bpm > 0;
    const previous = elapsed;
    if (started) elapsed += Math.max(0, dt) * (live ? audio.bpm : sequence.bpm) / 60;
    else if (live && !audio.isBeat && Number.isFinite(audio.beatPhase)) elapsed = Math.min(0.99, Math.max(0, audio.beatPhase));
    // Soft PLL nudge toward nearest beat instead of jarring hard snap
    if (live && audio.isBeat) {
      const target = Math.round(elapsed);
      elapsed = Math.max(previous, elapsed + (target - elapsed) * 0.38);
    }
    started = true;
    if (!loop && elapsed >= length) return null;
    const beat = elapsed % length;
    const index = Math.max(0, frames.findIndex((step) => beat < step.start + step.beats));
    const current = frames[index];
    const phase = beat - current.start;
    const frame = (step: typeof current, beatOffset: number): ChoreographyStepFrame => ({
      action: step.action, clip: step.clip, beat: beatOffset, time: beatOffset / step.beats * (step.clip?.duration ?? 0),
    });
    const from = frame(current, phase);
    const next = frames[index + 1] ?? (loop ? frames[0] : null);
    const transition = Math.min(current.transition, (next?.beats ?? current.beats) / 2);
    const t = transition > 0 ? Math.max(0, (phase - (current.beats - transition)) / transition) : 0;
    const nextBeat = next ? Math.min(next.beats * 0.5, t * transition) : 0;
    return { from, to: next && t > 0 ? frame(next, nextBeat) : null, blend: t * t * (3 - 2 * t), beat };
  };
}
