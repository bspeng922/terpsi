/**
 * usePetSpeech — Manages speech bubble state, smart auto-dismiss timing, and TTS audio playback.
 *
 * CALLING SPEC:
 *   const speech = usePetSpeech({ bridge, autoSpeakReplies, speechVoice, hasSpeechModel, isSendingChat, pendingTool });
 *   speech.showBubble(text, source?, image?)
 *   speech.showNoticeBubble(text, isError?)
 *   speech.speakReply(text) -> Promise<void>
 *   speech.stopSpeechAudio() -> void
 *   speech.clearBubble() -> void
 *   Side effects: Manages HTMLAudioElement playback and auto-dismiss timers.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { attachSpeechAudioElement } from '../audio/audioSpeechMeter';
import type { DesktopBridge, GeneratedImage } from '../desktop';

export type BubbleSource = 'chatter' | 'chat' | 'reminder' | 'notice' | 'error';

export interface BubbleState {
  id: number;
  text: string | null;
  source: BubbleSource;
  image?: GeneratedImage | null;
  shownAt: number;
}

const INITIAL_BUBBLE: BubbleState = { id: 0, text: null, source: 'notice', image: null, shownAt: 0 };

interface UsePetSpeechOptions {
  bridge: DesktopBridge;
  autoSpeakReplies: boolean;
  speechVoice: string;
  hasSpeechModel: boolean;
}

export function usePetSpeech({
  bridge,
  autoSpeakReplies,
  speechVoice,
  hasSpeechModel,
}: UsePetSpeechOptions) {
  const [bubble, setBubble] = useState<BubbleState>(INITIAL_BUBBLE);
  const bubbleRef = useRef<BubbleState>(INITIAL_BUBBLE);
  bubbleRef.current = bubble;
  const [bubbleInteracting, setBubbleInteracting] = useState(false);
  const [holdDismiss, setHoldDismiss] = useState(false);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);
  const [activityTick, setActivityTick] = useState(0);

  const bubbleSeqRef = useRef(1);
  const activeBubbles = useRef(new Set<HTMLElement>());
  const speechAudioRef = useRef<HTMLAudioElement | null>(null);
  const speechMeterCleanupRef = useRef<(() => void) | null>(null);
  const speechRevision = useRef(0);

  const setBubbleInteraction = useCallback((element: HTMLElement, active: boolean) => {
    if (active) activeBubbles.current.add(element);
    else activeBubbles.current.delete(element);
    setBubbleInteracting(activeBubbles.current.size > 0);
  }, []);

  const showBubble = useCallback((text: string | null, source: BubbleSource = 'notice', image?: GeneratedImage | null) => {
    const id = bubbleSeqRef.current++;
    setBubble({ id, text, source, image: image ?? null, shownAt: Date.now() });
  }, []);

  const extendBubbleTimer = useCallback(() => {
    setActivityTick((value) => value + 1);
  }, []);

  const canReplaceChatter = useCallback((cooldownMs = 3500) => {
    const current = bubbleRef.current;
    if (current.image) return false;
    if (!current.text) return true;
    return current.source === 'chatter' && Date.now() - current.shownAt >= cooldownMs;
  }, []);

  const showNoticeBubble = useCallback((text: string, isError = false) => {
    showBubble(text, isError ? 'error' : 'notice');
  }, [showBubble]);

  const clearBubble = useCallback(() => {
    setBubble(INITIAL_BUBBLE);
  }, []);

  const clearBubbleImage = useCallback(() => {
    setBubble((prev) => ({ ...prev, image: null }));
  }, []);

  const stopSpeechAudio = useCallback(() => {
    speechRevision.current++;
    speechMeterCleanupRef.current?.();
    speechMeterCleanupRef.current = null;
    const audio = speechAudioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      speechAudioRef.current = null;
    }
    setIsSpeakingAudio(false);
  }, []);

  const speakReply = useCallback(async (text: string) => {
    if (!autoSpeakReplies || !hasSpeechModel || !text.trim()) return;
    stopSpeechAudio();
    const revision = speechRevision.current;
    try {
      const result = await bridge.generateSpeech({ text: text.slice(0, 600), voice: speechVoice });
      if (revision !== speechRevision.current) return;
      const audio = new Audio(`data:${result.mime};base64,${result.base64}`);
      speechAudioRef.current = audio;
      speechMeterCleanupRef.current = attachSpeechAudioElement(audio);
      setIsSpeakingAudio(true);
      const finish = () => {
        if (speechAudioRef.current === audio) {
          audio.onended = null;
          audio.onerror = null;
          speechMeterCleanupRef.current?.();
          speechMeterCleanupRef.current = null;
          speechAudioRef.current = null;
          setIsSpeakingAudio(false);
        }
      };
      audio.onended = finish;
      audio.onerror = finish;
      await audio.play();
    } catch {
      if (revision === speechRevision.current) {
        speechMeterCleanupRef.current?.();
        speechMeterCleanupRef.current = null;
        speechAudioRef.current = null;
        setIsSpeakingAudio(false);
      }
    }
  }, [autoSpeakReplies, bridge, hasSpeechModel, speechVoice, stopSpeechAudio]);

  useEffect(() => {
    if (!bubble.text || holdDismiss || bubble.source === 'reminder' || isSpeakingAudio || bubbleInteracting) {
      return;
    }
    const len = bubble.text.length;
    const duration = bubble.source === 'chatter'
      ? Math.min(7000, Math.max(4000, 2800 + len * 100))
      : bubble.source === 'chat'
        ? Math.min(18000, Math.max(8500, 5000 + len * 110))
        : 7000;
    const timer = window.setTimeout(() => {
      setBubble((current) => (current.id === bubble.id ? INITIAL_BUBBLE : current));
    }, duration);
    return () => window.clearTimeout(timer);
  }, [bubble, holdDismiss, isSpeakingAudio, bubbleInteracting, activityTick]);

  useEffect(() => stopSpeechAudio, [stopSpeechAudio]);

  return {
    bubble,
    isSpeakingAudio,
    setBubbleInteraction,
    setHoldDismiss,
    extendBubbleTimer,
    canReplaceChatter,
    showBubble,
    showNoticeBubble,
    clearBubble,
    clearBubbleImage,
    speakReply,
    stopSpeechAudio,
  } as const;
}
