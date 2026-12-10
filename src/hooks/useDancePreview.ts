/**
 * useDancePreview — Coordinates custom motion/choreography preview and playback requests
 * with cancellation guards and skeleton compatibility validation.
 *
 * CALLING SPEC:
 *   const { previewingDance, setPreviewingDance, previewDance, playDance, stopPreviewDance } = useDancePreview(options);
 *   Side effects: Compiles motions via danceLibrary and triggers stageRef.playDance / stopDance.
 */
import { useCallback, useRef, useState } from 'react';
import type { DesktopBridge } from '../desktop';
import type { useDanceLibrary } from './useDanceLibrary';
import { getAppLocale, translateText } from '../i18n';
import type { TerpsiStageHandle } from '../scene/TerpsiStage';
import type { MotionBone, MotionImport, SequenceDraft } from '../types/motions';

interface UseDancePreviewOptions {
  bridge: DesktopBridge;
  stageRef: React.MutableRefObject<TerpsiStageHandle | null>;
  danceLibrary: ReturnType<typeof useDanceLibrary>;
  motionBones: MotionBone[];
  canPreview: boolean;
  stageBlocked: boolean;
  audioIsPlaying: boolean;
  onWake: () => void;
}

export function useDancePreview({
  bridge,
  stageRef,
  danceLibrary,
  motionBones,
  canPreview,
  stageBlocked,
  audioIsPlaying,
  onWake,
}: UseDancePreviewOptions) {
  const [previewingDance, setPreviewingDance] = useState(false);
  const requestSeq = useRef(0);
  const canPreviewRef = useRef(canPreview);
  canPreviewRef.current = canPreview;
  const stageBlockedRef = useRef(stageBlocked);
  stageBlockedRef.current = stageBlocked;
  const audioIsPlayingRef = useRef(audioIsPlaying);
  audioIsPlayingRef.current = audioIsPlaying;
  const bonesRef = useRef(motionBones);
  bonesRef.current = motionBones;

  const previewDance = useCallback(
    async (
      sequence: SequenceDraft,
      clip?: MotionImport,
      syncMusic = true,
      stillAllowed: () => boolean = () => true,
      allowDuringVoice = false,
    ) => {
      if (!allowDuringVoice && !canPreviewRef.current) throw new Error(translateText('Please wait until the current voice or entrance animation finishes before previewing.'));
      const request = ++requestSeq.current;
      const compiled = await danceLibrary.prepare(sequence, clip);
      if (request !== requestSeq.current || !stillAllowed() || (!allowDuringVoice && !canPreviewRef.current)) return false;
      if (compiled.frames.some(({ clip: stepClip }) => stepClip && !stepClip.poseKeyframes?.length && !bonesRef.current.some((bone) => stepClip.channels.has(bone)))) {
        throw new Error(translateText('A clip in this routine has no matching bones for the current avatar.'));
      }
      if (clip && !syncMusic) compiled.bpm = (compiled.length / clip.duration) * 60;
      if (!stageRef.current?.playDance(compiled, syncMusic)) throw new Error(translateText('Please wait for the avatar to finish loading before previewing.'));
      onWake();
      return true;
    },
    [danceLibrary, onWake, stageRef],
  );

  const playDance = useCallback(
    async (id: string, syncMusic = true, stillAllowed?: () => boolean, allowDuringVoice = false) => {
      const sequence = danceLibrary.getSequence(id);
      if (!sequence) throw new Error(translateText('Could not find this motion or choreography.'));
      return previewDance(sequence, undefined, syncMusic, stillAllowed, allowDuringVoice);
    },
    [danceLibrary, previewDance],
  );

  const stopPreviewDance = useCallback(() => {
    requestSeq.current++;
    stageRef.current?.stopDance();
  }, [stageRef]);

  const performCustomMotion = useCallback(
    async (request: { motionId?: string; description?: string }): Promise<string> => {
      if (stageBlockedRef.current) {
        return translateText('Please wait until the current entrance animation finishes before performing a custom motion.');
      }
      const rawId = request.motionId?.trim();
      const description = request.description?.trim();
      if (rawId) {
        const matched = danceLibrary.getSequence(rawId)
          ? { id: rawId, name: danceLibrary.getSequence(rawId)!.name }
          : danceLibrary.customMotions.find((item) => item.name.toLowerCase() === rawId.toLowerCase());
        if (matched) {
          await playDance(matched.id, audioIsPlayingRef.current, undefined, true);
          return translateText('Got it! Performing "{name}" right now.', { name: matched.name });
        }
        if (!description) return translateText('Could not find that custom motion in your library.');
      }
      if (!description) return translateText('Please tell me which motion or pose you would like me to perform.');
      const clip = await bridge.generateAiMotion({ description, locale: getAppLocale() });
      const beats = Math.min(32, Math.max(1, Math.round(clip.duration * 2)));
      await previewDance(
        { name: clip.name, bpm: 120, loop: false, steps: [{ motionId: 'motion-preview', beats, transition: 0.25 }] },
        clip, false, undefined, true,
      );
      return translateText('Got it! Performing "{name}" right now.', { name: clip.name });
    },
    [bridge, danceLibrary, playDance, previewDance],
  );

  return { previewingDance, setPreviewingDance, previewDance, playDance, stopPreviewDance, performCustomMotion } as const;
}
