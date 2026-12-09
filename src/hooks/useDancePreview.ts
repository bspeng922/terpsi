/**
 * useDancePreview — Coordinates custom motion/choreography preview and playback requests
 * with cancellation guards and skeleton compatibility validation.
 *
 * CALLING SPEC:
 *   const { previewingDance, setPreviewingDance, previewDance, playDance, stopPreviewDance } = useDancePreview(options);
 *   Side effects: Compiles motions via danceLibrary and triggers stageRef.playDance / stopDance.
 */
import { useCallback, useRef, useState } from 'react';
import type { useDanceLibrary } from './useDanceLibrary';
import { translateText } from '../i18n';
import type { TerpsiStageHandle } from '../scene/TerpsiStage';
import type { MotionBone, MotionImport, SequenceDraft } from '../types/motions';

interface UseDancePreviewOptions {
  stageRef: React.MutableRefObject<TerpsiStageHandle | null>;
  danceLibrary: ReturnType<typeof useDanceLibrary>;
  motionBones: MotionBone[];
  canPreview: boolean;
  onWake: () => void;
}

export function useDancePreview({
  stageRef,
  danceLibrary,
  motionBones,
  canPreview,
  onWake,
}: UseDancePreviewOptions) {
  const [previewingDance, setPreviewingDance] = useState(false);
  const requestSeq = useRef(0);
  const canPreviewRef = useRef(canPreview);
  canPreviewRef.current = canPreview;
  const bonesRef = useRef(motionBones);
  bonesRef.current = motionBones;

  const previewDance = useCallback(
    async (sequence: SequenceDraft, clip?: MotionImport, syncMusic = true, stillAllowed: () => boolean = () => true) => {
      if (!canPreviewRef.current) throw new Error(translateText('Please wait until the current voice or entrance animation finishes before previewing.'));
      const request = ++requestSeq.current;
      const compiled = await danceLibrary.prepare(sequence, clip);
      if (request !== requestSeq.current || !stillAllowed() || !canPreviewRef.current) return false;
      if (compiled.frames.some(({ clip: stepClip }) => stepClip && !bonesRef.current.some((bone) => stepClip.channels.has(bone)))) {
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
    async (id: string, syncMusic = true, stillAllowed?: () => boolean) => {
      const sequence = danceLibrary.getSequence(id);
      if (!sequence) throw new Error(translateText('Could not find this motion or choreography.'));
      return previewDance(sequence, undefined, syncMusic, stillAllowed);
    },
    [danceLibrary, previewDance],
  );

  const stopPreviewDance = useCallback(() => {
    requestSeq.current++;
    stageRef.current?.stopDance();
  }, [stageRef]);

  return { previewingDance, setPreviewingDance, previewDance, playDance, stopPreviewDance } as const;
}
