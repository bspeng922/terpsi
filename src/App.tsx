/**
 * App — Root renderer shell coordinating the dynamically scaled 3D desktop pet stage,
 * toggleable inline desktop chat, non-overlapping bubble layout, chatter/AI reactions, and control panel.
 *
 * CALLING SPEC:
 *   export default function App()
 *   Side effects: Subscribes to window.terpsi IPC events, syncs pet window layout bounds, manages WebGL stage refs.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { BASE_STAGE_HEIGHT, BASE_STAGE_WIDTH, BUBBLE_BAND, CHAT_BAND, clampPetScale } from '../desktop/pet-layout.mjs';
import type { AiSettings, DesktopEdgeState, PanelTab } from './desktop';
import { getMicrophoneOwner, subscribeMicrophone } from './audio/microphone';
import type { DesktopPresencePhase } from './components/DesktopPresence';
import { DesktopStageOverlay } from './components/DesktopStageOverlay';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExpandedTextCard } from './components/ExpandedTextCard';
import { SpeechBubble } from './components/SpeechBubble';
import { createChatterPicker, type ChatterCategory } from './engine/chatter';
import { applyCompanionSettings, type CompanionSettingsPatch } from './engine/companionSettings';
import { createInitialDanceState } from './engine/danceStateMachine';
import { REMINDER_SKILL } from './engine/skills';
import { executeBuiltinTool } from './engine/toolHandlers';
import { useAiInteractions } from './hooks/useAiInteractions';
import { useCompanionResource } from './hooks/useCompanionResource';
import { useCompanionSkills } from './hooks/useCompanionSkills';
import { useControlPanelPortal } from './hooks/useControlPanelPortal';
import { useCustomAvatars } from './hooks/useCustomAvatars';
import { useDanceLibrary } from './hooks/useDanceLibrary';
import { useDancePreview } from './hooks/useDancePreview';
import { useDesktopSync } from './hooks/useDesktopSync';
import { useMusicController } from './hooks/useMusicController';
import { usePetReactions } from './hooks/usePetReactions';
import { usePetSpeech } from './hooks/usePetSpeech';
import { useRealtimeSkill } from './hooks/useRealtimeSkill';
import { useReminderAndDates } from './hooks/useReminderAndDates';
import { useSkillBridge } from './hooks/useSkillBridge';
import { useSpeechRecording } from './hooks/useSpeechRecording';
import { useUserBehavior } from './hooks/useUserBehavior';
import { useWakeVoice } from './hooks/useWakeVoice';
import { TerpsiStage, type TerpsiStageHandle } from './scene/TerpsiStage';
import { STREET_SEQUENCE_ID } from './scene/choreography';
import { usePreferences } from './state/usePreferences';
import { createMusicTelemetryStore, IDLE_AUDIO_FRAME } from './utils/musicTelemetry';
import type {
  ActionType,
  AudioAnalysisFrame,
  AvatarId,
  DanceState,
  EmotionType,
  ReminderItem,
} from './types/terpsi';
import type { MotionBone } from './types/motions';

const ControlPanelShell = lazy(() => import('./components/ControlPanelShell')
  .then(({ ControlPanelShell }) => ({ default: ControlPanelShell })));
const CHATTER_CHANGES = ['chatter', 'chatter-settings'] as const;

const ZERO_EDGE_STATE: DesktopEdgeState = {
  scale: 1,
  edges: [],
  bubblePlacement: 'top',
  overhang: { left: 0, right: 0, top: 0, bottom: 0 },
};

export default function App() {
  const bridge = window.terpsi;
  const { preferences, update, reset, flush } = usePreferences();
  useEffect(() => bridge.onPrepareUpdate(flush), [bridge, flush]);
  const {
    petName,
    avatarId: savedAvatarId,
    activeCustomAvatarId,
    backdropId,
    petScale,
    showVisualizer,
    persona,
    personaDescription,
    mcpServers,
    companionSkills,
    quietCompanion,
    safetyMode,
    reminders,
    customSpecialDates,
    preferSystemAudio,
    autoSpeakReplies,
    speechVoice,
    enableAiProactive,
    lastTab: activeSection,
  } = preferences;

  const avatarId: AvatarId = activeCustomAvatarId ? 'custom' : savedAvatarId;
  const [ecoMode, setEcoMode] = useState(false);
  const [concertMode, setConcertMode] = useState(false);
  const [concertDrums, setConcertDrums] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [info, setInfo] = useState<{ chatShortcut: string | null; version: string; platform: string } | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [edgeState, setEdgeState] = useState<DesktopEdgeState>(ZERO_EDGE_STATE);
  const [isDragOverFile, setIsDragOverFile] = useState(false);
  const [opening, setOpening] = useState(true);
  const [avatarReady, setAvatarReady] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [suspended, setSuspended] = useState(false);
  const [expandedReply, setExpandedReply] = useState<string | null>(null);
  const presence = exiting ? 'exit' : opening ? (avatarReady ? 'enter' : 'loading') : null;

  const stageRef = useRef<TerpsiStageHandle | null>(null);
  const exitConcertRef = useRef<HTMLButtonElement | null>(null);
  const desktopChatInputRef = useRef<HTMLInputElement | null>(null);
  const focusTimerRef = useRef<number>(0);
  const dragRevision = useRef(0);
  const dragging = useRef(false);

  const [audioFrame, setAudioFrame] = useState<AudioAnalysisFrame>(IDLE_AUDIO_FRAME);
  const [danceState, setDanceState] = useState<DanceState>(() => createInitialDanceState());
  const [musicTelemetry] = useState(createMusicTelemetryStore);
  const [motionBones, setMotionBones] = useState<MotionBone[]>([]);
  const danceLibrary = useDanceLibrary(bridge, preferences.concertSequenceId);
  const { data: chatter } = useCompanionResource(bridge.getChatter, CHATTER_CHANGES);
  const chatterPicker = useMemo(() => createChatterPicker(chatter?.entries ?? []), [chatter?.entries]);
  const chatterLine = useCallback((category: ChatterCategory) => {
    if (chatter?.enabled) bridge.recordChatterInteraction({ persona, category });
    return chatterPicker(persona, category, petName);
  }, [bridge, chatter?.enabled, chatterPicker, persona, petName]);

  const {
    profile: behaviorProfile,
    recordEvent: recordBehavior,
    addHabitNote,
    deleteHabitNote,
    applyAnalysis,
    clearMemory: clearBehaviorMemory,
  } = useUserBehavior();
  const hasChatModel = Boolean(aiSettings?.defaults.chat);
  const remindersEnabled = mcpServers.some((server) => server.id === REMINDER_SKILL && server.enabled);
  const hasRealtimeModel = Boolean(aiSettings?.defaults.realtime);
  const hasStt = Boolean(aiSettings?.defaults.transcribe);
  const voiceBlocked = ecoMode || concertMode || opening || exiting || suspended;
  const micOwner = useSyncExternalStore(subscribeMicrophone, getMicrophoneOwner);
  const realtimeToolRef = useRef<(name: string, args: Record<string, unknown>) => Promise<string> | string>(() => '');
  const performCustomMotionRef = useRef<(req: { motionId?: string; description?: string }) => Promise<string> | string>(() => '');
  const voice = useRealtimeSkill({
    bridge, petName, persona, personaDescription, customMotions: danceLibrary.customMotions,
    available: companionSkills.realtime && hasRealtimeModel && !voiceBlocked,
    onToolCall: (name, args) => realtimeToolRef.current(name, args),
  });
  const inVoiceCall = voice.phase !== 'idle';
  const quietForRoutine = quietCompanion || voiceBlocked || inVoiceCall || micOwner === 'voice';
  const triggerStage = useCallback((action: ActionType, emotion: EmotionType, seconds: number) => {
    stageRef.current?.triggerAction(action, emotion, seconds);
  }, []);

  const {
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
  } = usePetSpeech({
    bridge,
    autoSpeakReplies: autoSpeakReplies && !inVoiceCall,
    speechVoice,
    hasSpeechModel: Boolean(aiSettings?.defaults.speech),
  });

  useEffect(() => {
    if (inVoiceCall) stopSpeechAudio();
  }, [inVoiceCall, stopSpeechAudio]);

  const wake = useCallback(() => setEcoMode(false), []);
  const updateCompanionSettings = useCallback((patch: CompanionSettingsPatch) => {
    update((current) => applyCompanionSettings(current, patch));
  }, [update]);
  const setActiveSection = useCallback((tab: PanelTab) => update({ lastTab: tab }), [update]);
  const setPetScale = useCallback((scale: number) => update({ petScale: scale }), [update]);
  const setBackdropId = useCallback((id: typeof backdropId) => update({ backdropId: id }), [update]);
  const setShowVisualizer = useCallback((show: boolean) => update({ showVisualizer: show }), [update]);
  const toggleAlwaysOnTop = useCallback(() => update((c) => ({ alwaysOnTop: !c.alwaysOnTop })), [update]);
  const setAlwaysOnTop = useCallback((alwaysOnTop: boolean) => update({ alwaysOnTop }), [update]);
  const setSafetyMode = useCallback((enabled: boolean) => update({ safetyMode: enabled }), [update]);
  const setPreferSystemAudio = useCallback((prefer: boolean) => update({ preferSystemAudio: prefer }), [update]);

  const openAndFocusChat = useCallback(() => {
    setEcoMode(false);
    setChatOpen(true);
    window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => desktopChatInputRef.current?.focus(), 60);
  }, []);

  const toggleChatWithFocus = useCallback(() => {
    setChatOpen((prev) => {
      const next = !prev;
      window.clearTimeout(focusTimerRef.current);
      if (next) focusTimerRef.current = window.setTimeout(() => desktopChatInputRef.current?.focus(), 60);
      return next;
    });
  }, []);

  useEffect(() => () => window.clearTimeout(focusTimerRef.current), []);

  const { panelDocument, panelVisible, openPanel, closePanel } = useControlPanelPortal({ bridge, petName, setActiveSection });

  const updateReminders = useCallback(
    (updater: (current: ReminderItem[]) => ReminderItem[]) => update((current) => ({ reminders: updater(current.reminders) })),
    [update],
  );

  const {
    engine: musicEngine,
    currentTrack,
    audioMode,
    systemAudioStatus,
    volume,
    toggleSystem,
    selectTrack,
    togglePlayback,
    setVolume,
    uploadAudio,
    toggleMicrophone,
    useSynth,
    pause: pauseMusic,
    play: playMusic,
  } = useMusicController({
    bridge,
    ecoMode,
    concertDrums,
    initialSystemAudio: preferSystemAudio,
    onNotice: showNoticeBubble,
    onWake: wake,
    onSystemAudioPreferenceChange: setPreferSystemAudio,
  });

  const canUseConcertDrums = concertMode && !suspended && !exiting && audioMode !== 'mic'
    && (!audioFrame.isPlaying || audioMode === 'system' && concertDrums);
  useEffect(() => {
    if (!concertDrums || canUseConcertDrums) return;
    musicEngine.setConcertBeatEnabled(false);
    setConcertDrums(false);
  }, [canUseConcertDrums, concertDrums, musicEngine]);

  const finishPresence = useCallback((phase: DesktopPresencePhase) => {
    if (phase === 'enter') setOpening(false);
    else bridge.finishExit();
  }, [bridge]);

  const setActiveCustomAvatarId = useCallback(
    (id: string | null) => update({ activeCustomAvatarId: id }),
    [update],
  );
  const setBuiltInAvatarId = useCallback(
    (id: Exclude<AvatarId, 'custom'>) => update({ avatarId: id, activeCustomAvatarId: null }),
    [update],
  );
  const recordAvatarChoice = useCallback(
    (name: string) => recordBehavior('avatar', name),
    [recordBehavior],
  );

  const {
    customAvatars,
    loadingCustomAvatarId,
    avatarStatus,
    selectBuiltInAvatar: handleSelectAvatar,
    importModel: handleImportModel,
    selectCustomAvatar: handleSelectCustomAvatar,
    rotateCustomAvatar: handleRotateCustomAvatar,
    deleteCustomAvatar: handleDeleteCustomAvatar,
  } = useCustomAvatars({
    bridge,
    stageRef,
    activeCustomAvatarId,
    onSetActiveCustomAvatarId: setActiveCustomAvatarId,
    onSetBuiltInAvatarId: setBuiltInAvatarId,
    onWake: wake,
    onRecordAvatar: recordAvatarChoice,
    onNotice: showNoticeBubble,
  });

  const executeMcpTool = useCallback((toolName: string, args: Record<string, unknown>): Promise<string> | string => executeBuiltinTool(toolName, args, {
    now: Date.now(),
    reminders,
    addReminder: (item) => updateReminders((current) => [item, ...current]),
    removeReminder: (id) => updateReminders((current) => current.filter((reminder) => reminder.id !== id)),
    updateCompanionSettings,
    music: {
      mode: musicEngine.getMode(), pause: pauseMusic,
      play: () => { setEcoMode(false); playMusic(); },
      selectTrack, getTrack: () => musicEngine.getTrack(),
    },
    switchAvatar: handleSelectAvatar,
    triggerAction: (action, emotion, seconds) => { setEcoMode(false); stageRef.current?.triggerAction(action, emotion, seconds); },
    performCustomMotion: (req) => performCustomMotionRef.current(req),
  }), [reminders, updateReminders, updateCompanionSettings, musicEngine, pauseMusic, playMusic, selectTrack, handleSelectAvatar]);
  realtimeToolRef.current = executeMcpTool;

  const {
    messages,
    isSendingChat,
    pendingTool,
    analyzingHabits,
    analyzeHabitsStatus,
    onBehaviorMemoryCleared,
    isBusy,
    triggerProactiveAi,
    sendSpecialGreeting,
    handleRequestCommentary,
    handleSendMessage,
    finishTool,
    handleAnalyzeHabits,
    clearChatHistory,
  } = useAiInteractions({
    bridge,
    petName,
    persona,
    personaDescription,
    hasChatModel,
    enableAiProactive: enableAiProactive && !quietForRoutine,
    mcpServers,
    reminders: remindersEnabled ? reminders : [],
    customSpecialDates,
    safetyMode,
    audioFrame,
    currentTrack,
    danceStage: danceState.stage,
    avatarId,
    behaviorProfile,
    companionSettings: {
      petName, persona, petScale, quietCompanion, roamEnabled: preferences.roamEnabled, autoSpeakReplies, showVisualizer,
    },
    customMotions: danceLibrary.customMotions,
    onWake: wake,
    onTriggerStage: triggerStage,
    onExecuteBuiltinTool: executeMcpTool,
    onShowBubble: showBubble,
    onShowNotice: showNoticeBubble,
    onClearBubble: clearBubble,
    onClearBubbleImage: clearBubbleImage,
    onSpeakReply: speakReply,
    onStopSpeech: stopSpeechAudio,
    onRecordChat: () => recordBehavior('chat'),
    onAddHabitNote: addHabitNote,
    onApplyAnalysis: applyAnalysis,
  });

  const speech = useSpeechRecording({
    bridge,
    available: hasStt && !voiceBlocked && !inVoiceCall && !pendingTool,
    onMessage: (text) => void handleSendMessage(text),
    onNotice: showNoticeBubble,
  });

  // Smooth Audio Ducking whenever Terpsi speaks, records speech, or is in a live voice call
  useEffect(() => {
    musicEngine.setDucked(isSpeakingAudio || speech.phase === 'recording' || inVoiceCall);
  }, [musicEngine, isSpeakingAudio, speech.phase, inVoiceCall]);
  useEffect(() => {
    if (!chatOpen) speech.cancel();
  }, [chatOpen, speech.cancel]);
  const wakeConfigured = preferences.voiceWakeMode === 'ordinary' ? hasStt : hasRealtimeModel && companionSkills.realtime;
  const wakeStatus = useWakeVoice({
    bridge, enabled: preferences.voiceWakeEnabled, word: preferences.voiceWakeWord, ready: wakeConfigured,
    paused: voiceBlocked || speech.phase !== 'idle' || inVoiceCall || isSpeakingAudio || isSendingChat || Boolean(pendingTool),
    onWake: () => {
      if (voiceBlocked || isBusy() || isSpeakingAudio) return;
      if (preferences.voiceWakeMode === 'realtime') {
        void voice.start();
      } else {
        setChatOpen(true);
        void speech.start(true);
      }
    },
  });

  const { previewingDance, setPreviewingDance, previewDance, playDance, stopPreviewDance, performCustomMotion } = useDancePreview({
    bridge, stageRef, danceLibrary, motionBones, audioIsPlaying: audioFrame.isPlaying,
    stageBlocked: opening || exiting || suspended,
    canPreview: !opening && !exiting && !suspended && !inVoiceCall && speech.phase === 'idle', onWake: wake,
  });
  performCustomMotionRef.current = performCustomMotion;

  const canPresentDrop = useRef<() => boolean>(() => false);
  const canChangeClickBubble = useCallback(
    () => !isSendingChat && !pendingTool && canReplaceChatter(3500),
    [canReplaceChatter, isSendingChat, pendingTool],
  );

  canPresentDrop.current = () => !dragging.current && !quietForRoutine && !isBusy() && !isSpeakingAudio && canReplaceChatter(3500);

  const { dispatchSkillEvent, runSkill, skillErrors } = useSkillBridge({
    bridge,
    servers: mcpServers,
    chatter,
    dances: danceLibrary.data,
    petName,
    avatarId,
    ecoMode,
    concertMode,
    quietCompanion,
    inVoiceCall,
    audioIsPlaying: audioFrame.isPlaying,
    remindersEnabled,
    autoSpeakReplies,
    hasSpeechModel: Boolean(aiSettings?.defaults.speech),
    bubbleIsReminder: Boolean(bubble.text && bubble.source === 'reminder'),
    isBusy,
    playDance,
    updateReminders,
    triggerStage,
    showBubble,
    speakReply,
    selectAvatar: handleSelectAvatar,
    playMusic,
    pauseMusic,
  });

  useEffect(() => {
    setHoldDismiss(isSendingChat || Boolean(pendingTool));
  }, [isSendingChat, pendingTool, setHoldDismiss]);

  const hasBubble = !ecoMode && !exiting && Boolean(bubble.text || isSendingChat || pendingTool || bubble.image);
  const hasChat = !ecoMode && !exiting && chatOpen;

  useDesktopSync({
    bridge,
    locale: preferences.locale, petName,
    persona,
    petScale, roamEnabled: preferences.roamEnabled, alwaysOnTop: preferences.alwaysOnTop, onToggleAlwaysOnTop: toggleAlwaysOnTop,
    ecoMode,
    setEcoMode,
    concertMode,
    setConcertMode,
    opening,
    setOpening,
    avatarReady,
    exiting,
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
    audioIsPlaying: audioFrame.isPlaying,
    danceStage: danceState.stage,
    danceActiveAction: danceState.activeAction,
    quietForRoutine,
    bubbleText: bubble.text,
    isSendingChat,
    hasPendingTool: Boolean(pendingTool),
    exitConcertRef,
    desktopChatInputRef,
    dragRevision,
    canPresentDrop,
    musicEngine,
    musicTelemetry,
    idleAudioFrame: IDLE_AUDIO_FRAME,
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
  });

  const {
    onRemindersDue,
    handleAddReminder,
    handleDeleteReminder,
    handleTriggerTestReminder,
    handleAddSpecialDate,
    handleRemoveSpecialDate,
    handleResetPreferences,
  } = useReminderAndDates({
    petName,
    remindersEnabled,
    inVoiceCall,
    musicEngine,
    stageRef,
    setEcoMode,
    update,
    reset,
    updateReminders,
    showBubble,
    showNoticeBubble,
    speakReply,
    dispatchSkillEvent,
  });

  useCompanionSkills({
    bridge, reminders, remindersEnabled: remindersEnabled && !exiting,
    hourlyEnabled: companionSkills.hourly,
    stretchEnabled: companionSkills.stretch,
    quiet: quietForRoutine || audioFrame.isPlaying,
    onRemindersDue,
    onCompanionNotice: (kind, text) => {
      if (bubble.text || hasChat || isBusy()) return;
      if (kind === 'stretch') stageRef.current?.triggerAction('stretch', 'happy', 2.6);
      showBubble(text, 'chatter');
    },
  });

  const handleTelemetry = useCallback((frame: AudioAnalysisFrame, dance: DanceState) => {
    musicTelemetry.publish(frame, dance);
    setAudioFrame((previous) => previous.isPlaying !== frame.isPlaying || previous.bpm !== frame.bpm ? frame : previous);
    setDanceState((previous) => previous.stage !== dance.stage || previous.activeAction !== dance.activeAction ? dance : previous);
  }, [musicTelemetry]);

  const { handlePetInteract, handleDropFile } = usePetReactions({
    stageRef,
    dragRevision,
    dragging,
    canChangeBubble: canChangeClickBubble,
    chatterLine,
    dispatchSkillEvent,
    recordBehavior,
    showBubble,
    showNoticeBubble,
    triggerProactiveAi,
    openAndFocusChat,
    toggleChatWithFocus,
    handleImportModel,
    uploadAudio,
    setIsDragOverFile,
  });

  const handleScaleWheel = useCallback((delta: number) => {
    update((current) => ({
      petScale: clampPetScale(current.petScale + delta),
    }));
  }, [update]);

  const dismissBubble = () => {
    stopSpeechAudio();
    if (pendingTool) finishTool(pendingTool, false);
    else clearBubble();
  };

  const bubbleElement = (
    <SpeechBubble
      petName={petName}
      text={bubble.text}
      isReminderAlert={bubble.source === 'reminder'}
      isError={bubble.source === 'error'}
      isLoading={isSendingChat}
      isSpeaking={isSpeakingAudio}
      image={bubble.image}
      pendingTool={pendingTool}
      onInteractionChange={setBubbleInteraction}
      onPageTurn={extendBubbleTimer}
      onExpandText={(fullText) => {
        setExpandedReply(fullText);
        openPanel();
      }}
      onDismiss={dismissBubble}
      onApproveTool={(tool) => finishTool(tool, true)}
      onRejectTool={(tool) => finishTool(tool, false)}
    />
  );

  const stageWidth = Math.round(BASE_STAGE_WIDTH * edgeState.scale);
  const stageHeight = Math.round(BASE_STAGE_HEIGHT * edgeState.scale);
  const overhang = edgeState.overhang;
  const bubbleAtTop = edgeState.bubblePlacement === 'top';
  const stageBottomOffset = CHAT_BAND + (bubbleAtTop ? 0 : BUBBLE_BAND);
  const chatBottomOffset = 6 + (bubbleAtTop ? 0 : BUBBLE_BAND) + overhang.bottom;

  return (
    <div
      className={concertMode ? 'desktop-pet concert-pet' : 'desktop-pet'}
      data-stage={danceState.stage}
      data-action={danceState.activeAction}
      data-avatar={avatarId}
      data-eco={ecoMode}
      onDragOver={(event) => { event.preventDefault(); if (!concertMode) setIsDragOverFile(true); }}
      onDragLeave={() => setIsDragOverFile(false)}
      onDrop={concertMode ? (event) => event.preventDefault() : handleDropFile}
    >
      <ErrorBoundary label="3D Stage" compact>
        <TerpsiStage
          petName={petName}
          musicEngine={musicEngine}
          avatarId={avatarId}
          backdropId={backdropId}
          ecoMode={ecoMode && !exiting}
          concertMode={concertMode}
          concertDance={danceLibrary.concertDance}
          onMotionBones={setMotionBones}
          onDancePreview={setPreviewingDance}
          presence={presence}
          onAvatarReady={() => setAvatarReady(true)}
          onPresenceFinished={finishPresence}
          listeningToVoice={inVoiceCall || speech.phase === 'recording'}
          showVisualizer={showVisualizer}
          initialDanceState={danceState}
          onTelemetry={handleTelemetry}
          onPetInteract={handlePetInteract}
          onScaleWheel={handleScaleWheel}
          stageRef={stageRef}
          className={concertMode ? 'desktop-stage' : 'desktop-stage-sized'}
          style={concertMode ? undefined : {
            width: `${stageWidth}px`,
            height: `${stageHeight}px`,
            bottom: `${stageBottomOffset}px`,
          }}
        />
      </ErrorBoundary>

      <DesktopStageOverlay
        petName={petName}
        concertMode={concertMode}
        concertDrums={concertDrums}
        canUseConcertDrums={canUseConcertDrums}
        isPlayingMusic={audioFrame.isPlaying}
        exitConcertRef={exitConcertRef}
        onToggleConcertDrums={() => setConcertDrums(musicEngine.setConcertBeatEnabled(!concertDrums))}
        onExitConcert={() => bridge.setConcertMode(false)}
        showPetBubble={hasBubble && !(panelVisible && (bubble.source === 'error' || pendingTool))}
        bubbleSource={bubble.source}
        bubbleElement={bubbleElement}
        bubbleAtTop={bubbleAtTop}
        overhang={overhang}
        hasChat={hasChat}
        chatBottomOffset={chatBottomOffset}
        stageBottomOffset={stageBottomOffset}
        isSendingChat={isSendingChat}
        hasPendingTool={Boolean(pendingTool)}
        hasStt={hasStt && !inVoiceCall && !voiceBlocked}
        desktopChatInputRef={desktopChatInputRef}
        speech={speech}
        onSendMessage={(text) => void handleSendMessage(text)}
        onCloseChat={() => setChatOpen(false)}
        inVoiceCall={inVoiceCall}
        voicePhase={voice.phase}
        exiting={exiting}
        onStopVoice={() => voice.stop()}
        isDragOverFile={isDragOverFile}
      />

      {panelDocument && createPortal(
        <ErrorBoundary label="Partner Handbook">
          <Suspense fallback={<main className="settings-section m-5" role="status">Opening Partner Handbook…</main>}>
          <ControlPanelShell
          petName={petName}
          ecoMode={ecoMode}
          onToggleEco={() => setEcoMode((value) => !value)}
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          noticeBanner={panelVisible && (bubble.source === 'error' || pendingTool)
            ? bubbleElement
            : expandedReply
              ? <ExpandedTextCard petName={petName} text={expandedReply} onClose={() => setExpandedReply(null)} />
              : null}
          currentTrack={currentTrack}
          audioMode={audioMode}
          audioFrame={audioFrame}
          musicTelemetry={musicTelemetry}
          supportsSystemAudio={bridge.supportsSystemAudio}
          systemAudioStatus={systemAudioStatus}
          danceState={danceState}
          volume={volume}
          onSelectTrack={(trackId) => {
            const track = selectTrack(trackId);
            recordBehavior('music', track.title);
          }}
          onTogglePlay={togglePlayback}
          onVolumeChange={setVolume}
          onUploadAudio={(file) => void uploadAudio(file)}
          onToggleMic={() => void toggleMicrophone()}
          onToggleSystem={toggleSystem}
          onUseSynth={useSynth}
          onRequestCommentary={() => void handleRequestCommentary()}
          avatarId={avatarId}
          customAvatars={customAvatars}
          activeCustomAvatarId={activeCustomAvatarId}
          loadingCustomAvatarId={loadingCustomAvatarId}
          avatarStatus={avatarStatus}
          petScale={petScale}
          backdropId={backdropId}
          onSelectAvatar={handleSelectAvatar}
          onSelectCustomAvatar={(id) => void handleSelectCustomAvatar(id)}
          onDeleteCustomAvatar={(id) => void handleDeleteCustomAvatar(id)}
          onRotateCustomAvatar={() => void handleRotateCustomAvatar()}
          onImportModel={(file) => void handleImportModel(file)}
          onTriggerPose={(action: ActionType, emotion: EmotionType) => {
            setEcoMode(false);
            stageRef.current?.triggerAction(action, emotion, action === 'dance_combo' ? 4 : 2.4);
          }}
          skillLibrary={{
            servers: mcpServers, reminders, visible: panelVisible, companionSkills, voice, hasRealtimeModel, hasChatModel,
            runSkill, skillErrors,
            runAgentSkill: (skill, task) => {
              if (exiting || concertMode || inVoiceCall || isBusy()) return false;
              closePanel();
              setChatOpen(true);
              void handleSendMessage(task, skill);
              return true;
            },
            voiceBlocked,
            wakeVoice: {
              voiceWakeEnabled: preferences.voiceWakeEnabled, voiceWakeWord: preferences.voiceWakeWord, voiceWakeMode: preferences.voiceWakeMode,
              configured: wakeConfigured, ...wakeStatus, onChange: update,
            },
            onToggleCompanionSkill: (id) => update((current) => ({
              companionSkills: { ...current.companionSkills, [id]: !current.companionSkills[id] },
            })),
            onUpdateServers: (change) => update((current) => ({ mcpServers: change(current.mcpServers) })),
            onAddReminder: handleAddReminder,
            onDeleteReminder: handleDeleteReminder,
            onTriggerTestReminder: handleTriggerTestReminder,
          }}
          danceLibrary={{
            data: danceLibrary.data, error: danceLibrary.error, bones: motionBones,
            concertId: preferences.concertSequenceId === null || preferences.concertSequenceId === STREET_SEQUENCE_ID
              || danceLibrary.data?.sequences.some(({ id }) => id === preferences.concertSequenceId)
              ? preferences.concertSequenceId : STREET_SEQUENCE_ID,
            onConcertChange: (id) => update({ concertSequenceId: id }),
            onPreview: async (sequence, clip, syncMusic) => { await previewDance(sequence, clip, syncMusic); },
            onPlay: async (id, syncMusic) => { await playDance(id, syncMusic); },
            onStop: stopPreviewDance,
          }}
          persona={persona}
          personaDescription={personaDescription}
          onPetNameChange={(name) => updateCompanionSettings({ petName: name })}
          onPersonaChange={(nextPersona, nextDesc) => {
            update(nextDesc !== undefined
              ? { persona: nextPersona, personaDescription: nextDesc }
              : { persona: nextPersona });
          }}
          onPersonaDescriptionChange={(desc) => update({ personaDescription: desc })}
          onScaleChange={setPetScale}
          onBackdropChange={setBackdropId}
          showVisualizer={showVisualizer}
          onToggleVisualizer={() => setShowVisualizer(!showVisualizer)}
          roamEnabled={preferences.roamEnabled}
          onToggleRoam={() => update((current) => ({ roamEnabled: !current.roamEnabled }))}
          locale={preferences.locale} onLocaleChange={(locale) => update({ locale })} alwaysOnTop={preferences.alwaysOnTop}
          onAlwaysOnTopChange={setAlwaysOnTop}
          quietCompanion={quietCompanion}
          onToggleQuietCompanion={() => update((current) => ({ quietCompanion: !current.quietCompanion }))}
          preferSystemAudio={preferSystemAudio}
          onTogglePreferSystemAudio={() => setPreferSystemAudio(!preferSystemAudio)}
          autoSpeakReplies={autoSpeakReplies}
          onToggleAutoSpeak={() => update({ autoSpeakReplies: !autoSpeakReplies })}
          speechVoice={speechVoice}
          onSpeechVoiceChange={(voice) => update({ speechVoice: voice })}
          onAiSettingsSaved={setAiSettings}
          safetyMode={safetyMode}
          onToggleSafetyMode={() => setSafetyMode(!safetyMode)}
          onResetPosition={bridge.resetPosition}
          messageCount={messages.length}
          onClearChat={clearChatHistory}
          onResetPreferences={handleResetPreferences}
          chatShortcut={info?.chatShortcut ?? null}
          appVersion={info?.version ?? null}
          platform={info?.platform ?? null}
          onDropFile={handleDropFile}
          behaviorProfile={behaviorProfile}
          hasChatModel={hasChatModel}
          enableAiProactive={enableAiProactive}
          analyzingHabits={analyzingHabits}
          analyzeHabitsStatus={analyzeHabitsStatus}
          customSpecialDates={customSpecialDates}
          onToggleAiProactive={() => update({ enableAiProactive: !enableAiProactive })}
          onAnalyzeHabits={() => void handleAnalyzeHabits()}
          onSendSpecialGreeting={() => void sendSpecialGreeting(true)}
          onAddSpecialDate={handleAddSpecialDate}
          onRemoveSpecialDate={handleRemoveSpecialDate}
          onDeleteHabitNote={deleteHabitNote}
          onClearBehaviorMemory={() => {
            clearBehaviorMemory();
            onBehaviorMemoryCleared();
          }}
        />
          </Suspense>
        </ErrorBoundary>,
        panelDocument.body,
      )}
    </div>
  );
}
