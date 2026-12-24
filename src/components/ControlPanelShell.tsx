/**
 * ControlPanelShell — Settings workspace with left navigation menu and right content pane.
 *
 * CALLING SPEC:
 *   <ControlPanelShell ...props />
 *   Side effects: None; delegates all state updates via callbacks.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bot,
  BookOpen,
  Footprints,
  Info,
  ListMusic,
  Moon,
  Music,
  Palette,
  Plug,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { AiSettings, PanelTab, SystemAudioStatus } from '../desktop';
import { getStageDisplayLabel } from '../engine/danceStateMachine';
import type { UserBehaviorProfile } from '../engine/userBehavior';
import { useI18n, type AppLocale } from '../i18n';
import type {
  ActionType,
  AudioAnalysisFrame,
  AudioSourceMode,
  AvatarId,
  BackdropId,
  CustomAvatarEntry,
  DanceState,
  EmotionType,
  PersonaId,
  SpecialDateItem,
  TrackInfo,
} from '../types/terpsi';
import { AiSettingsTab } from './AiSettingsTab';
import { AvatarSelectionSection } from './AvatarSelectionSection';
import { GlassRefraction } from './GlassRefraction';
import { LocaleMenu } from './LocaleMenu';
import { PresetActionsSection } from './PresetActionsSection';
import { SkillLibraryTab, type SkillLibraryTabProps } from './SkillLibraryTab';
import { ChatterSection } from './settings/ChatterSection';
import { DanceLibrary, type DanceLibraryProps } from './DanceLibrary';
import { MusicTab, type MusicTelemetry } from './MusicTab';
import { AboutSection } from './settings/AboutSection';
import { AppearanceSettingsSection } from './settings/AppearanceSettingsSection';
import { BehaviorMemoryCard } from './settings/BehaviorMemoryCard';
import { PersonaSettingsSection } from './settings/PersonaSettingsSection';
import { SecuritySettingsSection } from './settings/SecuritySettingsSection';

interface MenuItem {
  id: PanelTab;
  label: string;
  subtitle: string;
  icon: typeof Sparkles;
}

const MENU_GROUPS: ReadonlyArray<{ title: string; items: ReadonlyArray<MenuItem> }> = [
  {
    title: 'Companion & Daily',
    items: [
      { id: 'persona', label: 'My Companion', subtitle: 'Customize name, wake word, 3D avatar, and SOUL.md', icon: Sparkles },
      { id: 'appearance', label: 'Desktop Habits', subtitle: 'Size, window layer, lighting, audio ring, and companion rhythm', icon: Palette },
      { id: 'motions', label: 'Motion Library', subtitle: 'Preset actions, signature moves, AI custom motions, and beat choreography', icon: Footprints },
      { id: 'music', label: 'Music Stage', subtitle: 'Audio sources and real-time beat spectrum', icon: Music },
    ],
  },
  {
    title: 'Intelligence & Memory',
    items: [
      { id: 'mcp', label: 'Skill Tree', subtitle: 'Unlock abilities in the skill tree and open detail pages to configure', icon: Plug },
      { id: 'ai', label: 'Brain & Voice', subtitle: 'Configure AI providers, model routing, TTS, STT, and image generation', icon: Bot },
      { id: 'memory', label: 'Diary & Memory', subtitle: 'Long-term memory, habits, special dates, and interactive chatter', icon: BookOpen },
    ],
  },
  {
    title: 'System & Privacy',
    items: [
      { id: 'security', label: 'Privacy & Data', subtitle: 'Tool approval safety and local session cleanup', icon: ShieldCheck },
      { id: 'about', label: 'About', subtitle: 'Version details, platform info, and software updates', icon: Info },
    ],
  },
];

const ALL_MENU_ITEMS: ReadonlyArray<MenuItem> = MENU_GROUPS.flatMap((group) => group.items);

interface ControlPanelShellProps {
  petName: string;
  ecoMode: boolean;
  onToggleEco: () => void;
  activeSection: PanelTab;
  onSelectSection: (section: PanelTab) => void;
  noticeBanner: ReactNode | null;
  currentTrack: TrackInfo;
  audioMode: AudioSourceMode;
  audioFrame: AudioAnalysisFrame;
  musicTelemetry: MusicTelemetry;
  supportsSystemAudio: boolean;
  systemAudioStatus: SystemAudioStatus;
  danceState: DanceState;
  volume: number;
  onSelectTrack: (trackId: string) => void;
  onTogglePlay: () => void;
  onVolumeChange: (v: number) => void;
  onUploadAudio: (file: File) => void;
  onToggleMic: () => void;
  onToggleSystem: () => void;
  onUseSynth: () => void;
  onRequestCommentary: () => void;
  avatarId: AvatarId;
  customAvatars: CustomAvatarEntry[];
  activeCustomAvatarId: string | null;
  loadingCustomAvatarId: string | null;
  avatarStatus: { text: string; isError: boolean } | null;
  petScale: number;
  backdropId: BackdropId;
  onSelectAvatar: (id: Exclude<AvatarId, 'custom'>) => void;
  onSelectCustomAvatar: (id: string) => void;
  onDeleteCustomAvatar: (id: string) => void;
  onRotateCustomAvatar: () => void;
  onImportModel: (file: File) => void;
  onTriggerPose: (action: ActionType, emotion: EmotionType) => void;
  skillLibrary: Omit<SkillLibraryTabProps, 'onOpenBrain'>;
  danceLibrary: DanceLibraryProps;
  persona: PersonaId;
  personaDescription: string;
  onPetNameChange: (name: string) => void;
  onPersonaChange: (persona: PersonaId, nextDescription?: string) => void;
  onPersonaDescriptionChange: (description: string) => void;
  onScaleChange: (scale: number) => void;
  onBackdropChange: (id: BackdropId) => void;
  showVisualizer: boolean;
  onToggleVisualizer: () => void;
  roamEnabled: boolean;
  onToggleRoam: () => void;
  locale: AppLocale;
  onLocaleChange: (locale: AppLocale) => void;
  alwaysOnTop: boolean;
  onAlwaysOnTopChange: (alwaysOnTop: boolean) => void;
  quietCompanion: boolean;
  onToggleQuietCompanion: () => void;
  preferSystemAudio: boolean;
  onTogglePreferSystemAudio: () => void;
  autoSpeakReplies: boolean;
  onToggleAutoSpeak: () => void;
  speechVoice: string;
  onSpeechVoiceChange: (voice: string) => void;
  onAiSettingsSaved: (settings: AiSettings) => void;
  safetyMode: boolean;
  onToggleSafetyMode: () => void;
  onResetPosition: () => void;
  messageCount: number;
  onClearChat: () => void;
  onResetPreferences: () => void;
  chatShortcut: string | null;
  appVersion: string | null;
  platform: string | null;
  onDropFile: (event: React.DragEvent) => void;
  behaviorProfile: UserBehaviorProfile;
  hasChatModel: boolean;
  enableAiProactive: boolean;
  analyzingHabits: boolean;
  analyzeHabitsStatus: string;
  customSpecialDates: SpecialDateItem[];
  onToggleAiProactive: () => void;
  onAnalyzeHabits: () => void;
  onSendSpecialGreeting: () => void;
  onAddSpecialDate: (title: string, monthDay: string) => void;
  onRemoveSpecialDate: (id: string) => void;
  onDeleteHabitNote: (id: string) => void;
  onClearBehaviorMemory: () => void;
}

export function ControlPanelShell(props: ControlPanelShellProps) {
  const {
    petName,
    ecoMode,
    onToggleEco,
    activeSection,
    onSelectSection,
    noticeBanner,
    currentTrack,
    audioMode,
    audioFrame,
    musicTelemetry,
    supportsSystemAudio,
    systemAudioStatus,
    danceState,
    volume,
    onSelectTrack,
    onTogglePlay,
    onVolumeChange,
    onUploadAudio,
    onToggleMic,
    onToggleSystem,
    onUseSynth,
    onRequestCommentary,
    avatarId,
    customAvatars,
    activeCustomAvatarId,
    loadingCustomAvatarId,
    avatarStatus,
    petScale,
    backdropId,
    onSelectAvatar,
    onSelectCustomAvatar,
    onDeleteCustomAvatar,
    onRotateCustomAvatar,
    onImportModel,
    onTriggerPose,
    skillLibrary,
    danceLibrary,
    persona,
    personaDescription,
    onPetNameChange,
    onPersonaChange,
    onPersonaDescriptionChange,
    onScaleChange,
    onBackdropChange,
    showVisualizer,
    onToggleVisualizer,
    roamEnabled,
    onToggleRoam,
    locale,
    onLocaleChange,
    alwaysOnTop,
    onAlwaysOnTopChange,
    quietCompanion,
    onToggleQuietCompanion,
    preferSystemAudio,
    onTogglePreferSystemAudio,
    autoSpeakReplies,
    onToggleAutoSpeak,
    speechVoice,
    onSpeechVoiceChange,
    onAiSettingsSaved,
    safetyMode,
    onToggleSafetyMode,
    onResetPosition,
    messageCount,
    onClearChat,
    onResetPreferences,
    chatShortcut,
    appVersion,
    platform,
    onDropFile,
    behaviorProfile,
    hasChatModel,
    enableAiProactive,
    analyzingHabits,
    analyzeHabitsStatus,
    customSpecialDates,
    onToggleAiProactive,
    onAnalyzeHabits,
    onSendSpecialGreeting,
    onAddSpecialDate,
    onRemoveSpecialDate,
    onDeleteHabitNote,
    onClearBehaviorMemory,
  } = props;

  const { t, localizeDanceStage } = useI18n();
  const panelRef = useRef<HTMLElement | null>(null);
  const [motionSubTab, setMotionSubTab] = useState<'choreography' | 'builtin'>('choreography');
  const effectiveSection: PanelTab = activeSection === 'avatar' ? 'persona' : activeSection;
  const currentMenu = ALL_MENU_ITEMS.find((item) => item.id === effectiveSection) ?? ALL_MENU_ITEMS[0];
  const CurrentIcon = currentMenu.icon;

  useEffect(() => {
    panelRef.current?.ownerDocument.defaultView?.scrollTo({ top: 0 });
  }, [activeSection, motionSubTab]);

  return (
    <main ref={panelRef} className="desktop-panel" onDragOver={(event) => event.preventDefault()} onDrop={onDropFile}>
      <header className="desktop-panel-header">
        <GlassRefraction />
        <div className="desktop-panel-header-inner">
          <div className="desktop-panel-brand">
            <div className="desktop-panel-title-row">
              <h1>{t("{name}'s Partner Handbook", { name: petName })}</h1>
              <span className={`desktop-status-pill${ecoMode ? ' is-resting' : audioFrame.isPlaying ? ' is-playing' : ''}`}>
                <span className="desktop-status-dot" aria-hidden="true" />
                {ecoMode ? t('Resting') : audioFrame.isPlaying ? `${Math.round(audioFrame.bpm)} BPM` : t('Online')}
              </span>
            </div>
            <p>{ecoMode ? t('Taking a nap. Wake me up anytime to chat.') : audioFrame.isPlaying
              ? `${audioMode === 'mic' ? t('Live Microphone') : audioMode === 'system' ? t('System Audio') : currentTrack.title} · ${localizeDanceStage(danceState.stage, getStageDisplayLabel(danceState.stage))}`
              : t('Right here. Double-click me or Ctrl+Click to chat.')}</p>
          </div>
          <div className="desktop-panel-header-actions">
            <LocaleMenu locale={locale} onChange={onLocaleChange} />
            <button type="button" className="desktop-secondary" onClick={onToggleEco}>
              {ecoMode ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              {ecoMode ? t('Wake Up') : t('Rest')}
            </button>
          </div>
        </div>
      </header>

      <div className="desktop-panel-content">
        {noticeBanner && <div className="desktop-panel-notice">{noticeBanner}</div>}

        <div className="settings-layout">
          <nav className="settings-subnav" aria-label={t('Settings Menu')}>
            {MENU_GROUPS.map((group) => (
              <div key={group.title} className="settings-nav-group">
                <span className="settings-nav-label">{t(group.title)}</span>
                <div className="settings-nav-items">
                  {group.items.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-current={effectiveSection === id ? 'page' : undefined}
                      onClick={() => onSelectSection(id)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span>{t(label)}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <div className="settings-body" key={effectiveSection}>
            <div className="settings-pane-intro">
              <span className="settings-pane-icon" aria-hidden="true">
                <CurrentIcon size={17} />
              </span>
              <div className="settings-pane-copy">
                <h2 className="settings-pane-title">{t(currentMenu.label)}</h2>
                <p className="settings-note">{t(currentMenu.subtitle)}</p>
              </div>
              {effectiveSection === 'motions' && (
                <div className="settings-segmented" role="tablist" aria-label={t('Motion sub-tabs')}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={motionSubTab === 'choreography'}
                    onClick={() => setMotionSubTab('choreography')}
                  >
                    <ListMusic size={13} aria-hidden="true" />
                    {t('Beat Choreography')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={motionSubTab === 'builtin'}
                    onClick={() => setMotionSubTab('builtin')}
                  >
                    <Footprints size={13} aria-hidden="true" />
                    {t('Built-in Motions')}
                  </button>
                </div>
              )}
            </div>
            {effectiveSection === 'persona' && (
              <div className="settings-stack">
                <AvatarSelectionSection
                  avatarId={avatarId}
                  customAvatars={customAvatars}
                  activeCustomAvatarId={activeCustomAvatarId}
                  loadingCustomAvatarId={loadingCustomAvatarId}
                  avatarStatus={avatarStatus}
                  petScale={petScale}
                  backdropId={backdropId}
                  onSelectAvatar={onSelectAvatar}
                  onSelectCustomAvatar={onSelectCustomAvatar}
                  onDeleteCustomAvatar={onDeleteCustomAvatar}
                  onRotateCustomAvatar={onRotateCustomAvatar}
                  onImportModel={onImportModel}
                  onOpenAppearance={() => onSelectSection('appearance')}
                />
                <PersonaSettingsSection
                  petName={petName}
                  persona={persona}
                  personaDescription={personaDescription}
                  wakeVoice={skillLibrary.wakeVoice}
                  onPetNameChange={onPetNameChange}
                  onPersonaChange={onPersonaChange}
                  onPersonaDescriptionChange={onPersonaDescriptionChange}
                />
              </div>
            )}

            {activeSection === 'memory' && <>
              <BehaviorMemoryCard
                profile={behaviorProfile}
                hasChatModel={hasChatModel}
                enableAiProactive={enableAiProactive}
                analyzing={analyzingHabits}
                analyzeStatus={analyzeHabitsStatus}
                customSpecialDates={customSpecialDates}
                onToggleAiProactive={onToggleAiProactive}
                onAnalyzeHabits={onAnalyzeHabits}
                onSendSpecialGreeting={onSendSpecialGreeting}
                onAddSpecialDate={onAddSpecialDate}
                onRemoveSpecialDate={onRemoveSpecialDate}
                onDeleteNote={onDeleteHabitNote}
                onClearMemory={onClearBehaviorMemory}
              />
              <ChatterSection currentPersona={persona} />
            </>}

            {activeSection === 'appearance' && (
              <AppearanceSettingsSection
                petScale={petScale}
                onScaleChange={onScaleChange}
                backdropId={backdropId}
                onBackdropChange={onBackdropChange}
                showVisualizer={showVisualizer}
                onToggleVisualizer={onToggleVisualizer}
                roamEnabled={roamEnabled}
                onToggleRoam={onToggleRoam}
                alwaysOnTop={alwaysOnTop}
                onAlwaysOnTopChange={onAlwaysOnTopChange}
                quietCompanion={quietCompanion}
                onToggleQuietCompanion={onToggleQuietCompanion}
                supportsSystemAudio={supportsSystemAudio}
                preferSystemAudio={preferSystemAudio}
                onTogglePreferSystemAudio={onTogglePreferSystemAudio}
                ecoMode={ecoMode}
                onToggleEco={onToggleEco}
                onResetPosition={onResetPosition}
              />
            )}

            {effectiveSection === 'motions' && (
              motionSubTab === 'choreography'
                ? <DanceLibrary {...danceLibrary} />
                : (
                  <PresetActionsSection
                    onTriggerPose={onTriggerPose}
                    onPlayBuiltInMotion={(id) => void danceLibrary.onPlay(id, false)}
                  />
                )
            )}

            {effectiveSection === 'music' && (
              <section className="settings-section">
                <MusicTab
                  currentTrack={currentTrack}
                  audioMode={audioMode}
                  telemetry={musicTelemetry}
                  visible={skillLibrary.visible}
                  supportsSystemAudio={supportsSystemAudio}
                  systemAudioStatus={systemAudioStatus}
                  platform={platform}
                  volume={volume}
                  onSelectTrack={onSelectTrack}
                  onTogglePlay={onTogglePlay}
                  onVolumeChange={onVolumeChange}
                  onUploadAudio={onUploadAudio}
                  onToggleMic={onToggleMic}
                  onToggleSystem={onToggleSystem}
                  onUseSynth={onUseSynth}
                  onRequestCommentary={onRequestCommentary}
                />
              </section>
            )}

            {activeSection === 'mcp' && (
              <SkillLibraryTab {...skillLibrary} onOpenBrain={() => onSelectSection('ai')} />
            )}

            {activeSection === 'ai' && (
              <AiSettingsTab
                autoSpeakReplies={autoSpeakReplies}
                speechVoice={speechVoice}
                onToggleAutoSpeak={onToggleAutoSpeak}
                onSpeechVoiceChange={onSpeechVoiceChange}
                onSettingsSaved={onAiSettingsSaved}
              />
            )}

            {activeSection === 'security' && (
              <SecuritySettingsSection
                safetyMode={safetyMode}
                onToggleSafetyMode={onToggleSafetyMode}
                messageCount={messageCount}
                onClearChat={onClearChat}
                onResetPreferences={onResetPreferences}
              />
            )}

            {activeSection === 'about' && (
              <AboutSection
                chatShortcut={chatShortcut}
                appVersion={appVersion}
                platform={platform}
              />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
