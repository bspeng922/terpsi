import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopBridge } from '../desktop';
import { BUILTIN_MOTION_MAP } from '../scene/builtInMotions';
import { ALL_CHOREOGRAPHY_ACTIONS, compileChoreography, STREET_SEQUENCE_ID, STREET_SHOWCASE, type CompiledChoreography } from '../scene/choreography';
import { loadNativeMotionUrl } from '../scene/nativeMotion';
import type { MotionContent, SequenceDraft } from '../types/motions';
import { useCompanionResource } from './useCompanionResource';

const MOTION_CHANGES = ['motions'] as const;
const streetShowcase = compileChoreography(STREET_SHOWCASE);

export function useDanceLibrary(bridge: DesktopBridge, concertId: string | null) {
  const { data, error } = useCompanionResource(bridge.listMotions, MOTION_CHANGES);
  const cache = useRef(new Map<string, Promise<MotionContent>>());
  const [concertDance, setConcertDance] = useState<CompiledChoreography | null>(() => concertId ? streetShowcase : null);

  useEffect(() => {
    // Invalidate stale clip promises whenever the motion store mutates
    const validIds = new Set(data?.clips.map(({ id }) => id) ?? []);
    for (const id of cache.current.keys()) {
      if (!validIds.has(id)) cache.current.delete(id);
    }
  }, [data]);

  const prepare = useCallback(async (sequence: SequenceDraft, sample?: MotionContent) => {
    const motionIds = [...new Set(sequence.steps.map(({ motionId }) => motionId).filter((id) => id.startsWith('motion-')))];
    const clips = new Map(await Promise.all(motionIds.map(async (id) => {
      if (id === 'motion-preview' && sample) return [id, sample] as const;
      let pending = cache.current.get(id);
      if (!pending) {
        pending = bridge.readMotion(id).catch((error) => {
          cache.current.delete(id);
          throw error;
        });
      }
      cache.current.delete(id);
      cache.current.set(id, pending);
      if (cache.current.size > 8) cache.current.delete(cache.current.keys().next().value!);
      return [id, await pending] as const;
    })));
    const nativeUrls = [...new Set(
      sequence.steps
        .map(({ motionId }) => BUILTIN_MOTION_MAP.get(motionId)?.nativeUrl)
        .filter((url): url is string => Boolean(url)),
    )];
    if (nativeUrls.length > 0) {
      await Promise.all(nativeUrls.map((url) => loadNativeMotionUrl(url).catch(() => undefined)));
    }
    return compileChoreography(sequence, clips);
  }, [bridge]);

  const storedChoice = data?.sequences.find(({ id }) => id === concertId);
  const choiceRevision = storedChoice?.revision;
  const choice = useRef(storedChoice);
  choice.current = storedChoice;
  useEffect(() => {
    let cancelled = false;
    const selected = choice.current;
    if (selected) {
      void prepare(selected).then((motion) => {
        if (!cancelled) setConcertDance(motion);
      }).catch(() => {
        if (!cancelled) setConcertDance(streetShowcase);
      });
    } else setConcertDance(concertId ? streetShowcase : null);
    return () => { cancelled = true; };
  }, [concertId, choiceRevision, prepare]);

  const getSequence = (id: string): SequenceDraft | undefined => {
    if (id === STREET_SEQUENCE_ID) return STREET_SHOWCASE;
    const builtInClip = BUILTIN_MOTION_MAP.get(id);
    if (builtInClip) {
      return {
        name: builtInClip.name,
        bpm: builtInClip.bpm,
        loop: false,
        steps: [{ motionId: builtInClip.id, beats: builtInClip.beats, transition: 0.5 }],
      };
    }
    const sequence = data?.sequences.find((entry) => entry.id === id);
    if (sequence) return sequence;
    const clip = data?.clips.find((entry) => entry.id === id);
    if (!clip && !ALL_CHOREOGRAPHY_ACTIONS.some((action) => action === id)) return undefined;
    const beats = clip ? Math.min(32, Math.max(1, Math.round(clip.duration * 2))) : 8;
    return { name: clip?.name ?? id, bpm: 120, loop: false, steps: [{ motionId: id, beats, transition: 0.5 }] };
  };

  const customMotions = useMemo(() => [
    ...(data?.sequences ?? []).map((seq) => ({ id: seq.id, name: seq.name, format: 'sequence' })),
    ...(data?.clips ?? []).map((clip) => ({ id: clip.id, name: clip.name, format: clip.format, description: clip.description })),
    ...Array.from(BUILTIN_MOTION_MAP.values()).map((clip) => ({ id: clip.id, name: clip.name, format: 'builtin' })),
  ], [data?.clips, data?.sequences]);

  return { data, customMotions, error, concertDance, prepare, getSequence };
}
