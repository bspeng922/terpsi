/**
 * useDesktopSync — Coordinates Electron IPC lifecycle listeners, window layout/roam/awake
 * synchronization, drag-edge reactions, and startup/idle proactive routines.
 *
 * CALLING SPEC:
 *   useDesktopSync(options) -> void
 *   Side effects: Registers Electron bridge listeners, updates pet window layout/roam/awake state,
 *   manages Escape concert exit and startup/idle timers.
 */
import { useEffect, useRef, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import type { AiSettings, DesktopEdgeState } from '../desktop';
import { cancelMicrophone } from '../audio/microphone';
import type { TerpsiMusicEngine } from '../audio/musicEngine';
import type { DesktopPresencePhase } from '../components/DesktopPresence';
import { getPersonaPreset, type ChatterCategory } from '../engine/chatter';
import { createInitialDanceState } from '../engine/danceStateMachine';
import type { BehaviorEventType } from '../engine/userBehavior';
import { setAppLocale, translateText, type AppLocale } from '../i18n';
import type { ActionType, AudioAnalysisFrame, DanceStage, DanceState, EmotionType, PersonaId } from '../types/terpsi';

interface MusicTelemetryBus {
  publish: (audio: AudioAnalysisFrame, dance: DanceState) => void;
}

export interface UseDesktopSyncOptions {
  bridge: Window['terpsi'];
  locale: AppLocale;
  petName: string;
  persona: PersonaId;
  petScale: number;
  roamEnabled: boolean;
  alwaysOnTop: boolean;
  onToggleAlwaysOnTop: () => void;
  ecoMode: boolean;
  setEcoMode: Dispatch<SetStateAction<boolean>>;
  concertMode: boolean;
  setConcertMode: Dispatch<SetStateAction<boolean>>;
  opening: boolean;
  setOpening: Dispatch<SetStateAction<boolean>>;
  avatarReady: boolean;
  exiting: boolean;
  setExiting: Dispatch<SetStateAction<boolean>>;
  setSuspended: Dispatch<SetStateAction<boolean>>;
  setChatOpen: Dispatch<SetStateAction<boolean>>;
  setIsDragOverFile: Dispatch<SetStateAction<boolean>>;
  setInfo: Dispatch<SetStateAction<{ chatShortcut: string | null; version: string; platform: string } | null>>;
  aiSettings: AiSettings | null;
  setAiSettings: Dispatch<SetStateAction<AiSettings | null>>;
  setEdgeState: Dispatch<SetStateAction<DesktopEdgeState>>;
  hasBubble: boolean;
  hasChat: boolean;
  previewingDance: boolean;
  inVoiceCall: boolean;
  presence: DesktopPresencePhase | 'loading' | null;
  audioIsPlaying: boolean;
  danceStage: DanceStage;
  danceActiveAction: ActionType;
  quietForRoutine: boolean;
  bubbleText: string | null;
  isSendingChat: boolean;
  hasPendingTool: boolean;
  exitConcertRef: RefObject<HTMLButtonElement | null>;
  desktopChatInputRef: RefObject<HTMLInputElement | null>;
  dragRevision: MutableRefObject<number>;
  canPresentDrop: MutableRefObject<() => boolean>;
  musicEngine: TerpsiMusicEngine;
  musicTelemetry: MusicTelemetryBus;
  idleAudioFrame: AudioAnalysisFrame;
  setAudioFrame: Dispatch<SetStateAction<AudioAnalysisFrame>>;
  setDanceState: Dispatch<SetStateAction<DanceState>>;
  stopSpeechAudio: () => void;
  openAndFocusChat: () => void;
  isBusy: () => boolean;
  chatterLine: (category: ChatterCategory) => string;
  recordBehavior: (type: BehaviorEventType, detail?: string) => void;
  showBubble: (text: string, source?: 'chat' | 'chatter' | 'notice' | 'reminder' | 'error') => void;
  triggerProactiveAi: (
    event: 'pat_head' | 'poke' | 'edge' | 'idle',
    fallbackLine: string,
    action: ActionType,
    emotion: EmotionType,
    edges?: DesktopEdgeState['edges'],
    canPresent?: () => boolean,
  ) => Promise<void>;
  sendSpecialGreeting: (manual: boolean) => Promise<void>;
}

export function useDesktopSync(options: UseDesktopSyncOptions): void {
  const {
    bridge,
    locale,
    petName,
    persona,
    petScale,
    roamEnabled,
    alwaysOnTop,
    onToggleAlwaysOnTop,
    ecoMode,
    setEcoMode,
    concertMode,
    setConcertMode,
    opening,
    setOpening,
    avatarReady,
    setExiting,
    setSuspended,
    setChatOpen,
    setIsDragOverFile,
    setInfo,
    aiSettings,
    setAiSettings,
    setEdgeState,
    hasBubble,
    hasChat,
    previewingDance,
    inVoiceCall,
    presence,
    audioIsPlaying,
    danceStage,
    danceActiveAction,
    quietForRoutine,
    bubbleText,
    isSendingChat,
    hasPendingTool,
    exitConcertRef,
    desktopChatInputRef,
    dragRevision,
    canPresentDrop,
    musicEngine,
    musicTelemetry,
    idleAudioFrame,
    setAudioFrame,
    setDanceState,
    stopSpeechAudio,
    openAndFocusChat,
    isBusy,
    chatterLine,
    recordBehavior,
    showBubble,
    triggerProactiveAi,
    sendSpecialGreeting,
  } = options;

  const specialGreetingCheckedRef = useRef(false);

  useEffect(() => {
    bridge.setUpdateBusy(inVoiceCall || hasPendingTool || isSendingChat);
  }, [bridge, inVoiceCall, hasPendingTool, isSendingChat]);

  useEffect(() => bridge.onExitRequested(() => {
    cancelMicrophone();
    musicEngine.sleep();
    stopSpeechAudio();
    setExiting(true);
  }), [bridge, musicEngine, setExiting, stopSpeechAudio]);

  useEffect(() => {
    const suspend = bridge.onSuspend(() => {
      cancelMicrophone();
      setSuspended(true);
    });
    const resume = bridge.onResume(() => setSuspended(false));
    return () => { suspend(); resume(); };
  }, [bridge, setSuspended]);

  useEffect(() => {
    if (!opening || avatarReady) return;
    const timer = window.setTimeout(() => setOpening(false), 8000);
    return () => window.clearTimeout(timer);
  }, [opening, avatarReady, setOpening]);

  useEffect(() => {
    setAppLocale(locale);
    bridge.setLocale?.(locale);
  }, [bridge, locale]);

  useEffect(() => {
    document.title = translateText('{name} · Desktop Companion', { name: petName }, locale);
    bridge.setCompanionName(petName);
  }, [bridge, locale, petName]);

  useEffect(() => bridge.onConcertMode((enabled) => {
    setConcertMode(enabled);
    if (enabled) {
      setOpening(false);
      setIsDragOverFile(false);
    }
  }), [bridge, setConcertMode, setIsDragOverFile, setOpening]);

  useEffect(() => {
    if (!concertMode) return;
    exitConcertRef.current?.focus({ preventScroll: true });
    function exitOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      bridge.setConcertMode(false);
    }
    window.addEventListener('keydown', exitOnEscape);
    return () => window.removeEventListener('keydown', exitOnEscape);
  }, [bridge, concertMode, exitConcertRef]);

  useEffect(() => {
    const unsubscribeSleep = bridge.onToggleSleep(() => setEcoMode((value) => !value));
    const unsubscribeTopmost = bridge.onToggleAlwaysOnTop(onToggleAlwaysOnTop);
    const unsubscribeToggleChat = bridge.onToggleChat((open) => {
      if (open) {
        openAndFocusChat();
      } else {
        setChatOpen(false);
        desktopChatInputRef.current?.blur();
      }
    });
    const unsubscribeEdgeState = bridge.onEdgeState(setEdgeState);
    void bridge.getInfo().then(setInfo, () => setInfo(null));
    void bridge.getAiSettings().then(setAiSettings, () => setAiSettings(null));
    return () => {
      unsubscribeSleep();
      unsubscribeTopmost();
      unsubscribeToggleChat();
      unsubscribeEdgeState();
    };
  }, [bridge, desktopChatInputRef, onToggleAlwaysOnTop, openAndFocusChat, setAiSettings, setChatOpen, setEcoMode, setEdgeState, setInfo]);

  useEffect(() => {
    void bridge.ready().catch(() => false).then((playEntrance) => {
      if (!playEntrance) setOpening(false);
    });
  }, [bridge, setOpening]);

  useEffect(() => {
    if (specialGreetingCheckedRef.current || !aiSettings || quietForRoutine || audioIsPlaying || isSendingChat || hasPendingTool) return;
    const timer = window.setTimeout(() => {
      if (isBusy()) return;
      specialGreetingCheckedRef.current = true;
      void sendSpecialGreeting(false);
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [aiSettings, audioIsPlaying, quietForRoutine, isBusy, isSendingChat, hasPendingTool, sendSpecialGreeting]);

  useEffect(() => {
    return bridge.onDragFinished(({ edges }) => {
      const revision = ++dragRevision.current;
      if (edges.length) recordBehavior('edge', edges.join(','));
      const canPresent = () => revision === dragRevision.current && canPresentDrop.current();
      if (!canPresent()) return;
      if (!edges.length) {
        showBubble(chatterLine('drag_end'), 'chatter');
        return;
      }
      const preset = getPersonaPreset(persona);
      void triggerProactiveAi('edge', chatterLine('edge'), preset.edgeAction, preset.edgeEmotion, edges, canPresent);
    });
  }, [bridge, canPresentDrop, chatterLine, dragRevision, persona, recordBehavior, showBubble, triggerProactiveAi]);

  useEffect(() => {
    bridge.setPetLayout({ scale: petScale, showBubble: hasBubble, showChat: hasChat });
  }, [bridge, petScale, hasBubble, hasChat]);

  const canRoam = roamEnabled && !concertMode && !ecoMode && !inVoiceCall && !presence && !hasBubble && !hasChat && !previewingDance
    && !audioIsPlaying && danceStage === 'idle' && danceActiveAction === 'none';
  useEffect(() => {
    bridge.setRoamEnabled(canRoam);
  }, [bridge, canRoam]);

  useEffect(() => {
    bridge.setAlwaysOnTop(alwaysOnTop);
  }, [bridge, alwaysOnTop]);

  useEffect(() => {
    bridge.setAwake(!ecoMode);
    if (ecoMode) {
      const idle = createInitialDanceState();
      musicTelemetry.publish(idleAudioFrame, idle);
      setAudioFrame(idleAudioFrame);
      setDanceState(idle);
      stopSpeechAudio();
    }
  }, [bridge, ecoMode, idleAudioFrame, musicTelemetry, setAudioFrame, setDanceState, stopSpeechAudio]);

  useEffect(() => {
    if (quietForRoutine || hasChat || bubbleText || isSendingChat || hasPendingTool || audioIsPlaying) return;
    const timer = window.setTimeout(() => {
      if (isBusy()) return;
      const preset = getPersonaPreset(persona);
      void triggerProactiveAi('idle', chatterLine('idle'), 'stretch', preset.defaultEmotion);
    }, 95000);
    return () => window.clearTimeout(timer);
  }, [quietForRoutine, hasChat, bubbleText, isSendingChat, hasPendingTool, audioIsPlaying, isBusy, persona, chatterLine, triggerProactiveAi]);
}
