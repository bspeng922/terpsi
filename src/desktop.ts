/**
 * DesktopBridge — Typed IPC contract between the Electron preload script and React UI.
 *
 * CALLING SPEC:
 *   const bridge = window.terpsi;
 *   bridge.chat({ message, persona, petName, personaDescription, enabledServers, history, context }) -> Promise<AiReply>
 *   bridge.fetchModels({ id, protocol, baseUrl, apiKey }) -> Promise<string[]>
 *   bridge.generateImage(prompt) -> Promise<GeneratedImage>
 *   bridge.generateSpeech({ text, voice, format }) -> Promise<GeneratedAudio>
 *   bridge.transcribeAudio({ base64, mime }) -> Promise<{ text: string }>
 */
import type { ChatMessage, CustomAvatarEntry, PersonaId } from './types/terpsi';
import type { SystemSpectrum } from './audio/systemAudioAnalysis';
import type { ChatterCategory } from './engine/chatter/types';
import type { DanceSequence, MotionContent, MotionEntry, MotionImport, MotionLibrary, SequenceDraft } from './types/motions';
import type { AppLocale } from './i18n/types';

export type PanelTab = 'persona' | 'appearance' | 'motions' | 'music' | 'mcp' | 'ai' | 'memory' | 'security' | 'about' | 'avatar';
export type SettingsSection = PanelTab;
export type BubblePlacement = 'top' | 'bottom';
export type ModelSlot = 'chat' | 'image' | 'speech' | 'transcribe' | 'realtime';
export type ProviderProtocol = 'openai' | 'anthropic';

export interface AiProvider {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  hasKey: boolean;
  models?: string[];
}

export interface AiSettings {
  providers: AiProvider[];
  defaults: Record<ModelSlot, { providerId: string; model: string } | null>;
}

export interface AiSettingsDraft extends AiSettings {
  providers: (AiProvider & { apiKey?: string })[];
}

export interface GeneratedImage {
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  base64: string;
}

export interface GeneratedAudio {
  mime: string;
  base64: string;
}

export interface AiReply {
  reply: string;
  functionCalls: {
    id: string;
    name: string;
    args: Record<string, unknown>;
    serverId?: string;
    externalToolName?: string;
  }[];
}

export interface AgentSkillRun {
  id: string;
  activation: string;
}

export interface ChatContext {
  memoryRevision: number;
  skillRun?: AgentSkillRun;
  fileRevision?: string;
}

export interface CompanionChatReply extends AiReply, ChatContext {
  local?: boolean;
  memoryFactId?: string;
}

export interface AgentSkillManifest {
  id: string;
  description: string;
  compatibility: string;
  allowedTools: string;
  hasScripts: boolean;
  referenceCount: number;
  version: string;
  hash: string;
  source: string;
}

export interface AgentSkillDraft {
  id: string;
  summary: string;
  createdAt: number;
  exampleCount: number;
}

export interface AgentSkillEntry extends AgentSkillManifest, AgentSkillRun {
  enabled: boolean;
  versions: Array<AgentSkillManifest & { installedAt: number }>;
  draft: AgentSkillDraft | null;
}

export interface AgentSkillPreview extends AgentSkillManifest {
  token: string;
  update: boolean;
  sameVersion: boolean;
  instructions: string;
  references: string[];
}

export interface DiaryFact {
  id: string;
  text: string;
  source: 'explicit' | 'reviewed';
  createdAt: number;
  updatedAt: number;
}

export interface DiaryCandidate {
  id: string;
  text: string;
  source: string | null;
  createdAt: number;
}

export type OrganizerInterval = 24 | 72 | 168;

export interface OrganizerStatus {
  enabled: boolean;
  chatterEnabled: boolean;
  intervalHours: OrganizerInterval;
  nextAt: number | null;
  lastAt: number | null;
  lastStatus: string;
  running: boolean;
  sampleCount: number;
  candidates: DiaryCandidate[];
}

export interface ChatterLine {
  id: string;
  persona: PersonaId;
  category: ChatterCategory;
  text: string;
  locked: boolean;
}

export interface ChatterVersion {
  id: number;
  createdAt: number;
  source: string;
  changes: Array<ChatterLine & { before?: string; reason: string }>;
}

export interface ChatterLibrary {
  version: number;
  entries: ChatterLine[];
  enabled: boolean;
  versions: ChatterVersion[];
}

export type ChatterProposal = Pick<ChatterLine, 'persona' | 'category' | 'text'> & { id?: string; reason?: string };
export type ChatterEdit = Omit<ChatterLine, 'id'> & { id?: string; version: number };

export type CompanionChange = 'skills' | 'memory' | 'memory-invalidated' | 'organizer' | 'chatter' | 'chatter-settings' | 'files' | 'motions';

export type WakeWord = string;
export type WakeDetection = { id: string } & ({ word: WakeWord } | { error: string });

export type DesktopEdge = 'left' | 'right' | 'top' | 'bottom';

export interface DesktopEdgeState {
  scale: number;
  edges: DesktopEdge[];
  bubblePlacement: BubblePlacement;
  overhang: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  };
}

export interface PetLayoutRequest {
  scale: number;
  showBubble: boolean;
  showChat: boolean;
}

export type DesktopCursor = { x: number; y: number; overPanel: boolean } | null;
export type SystemAudioStatus = 'idle' | 'starting' | 'ready' | 'waiting' | 'unavailable';
export type LoginItemStatus = 'unavailable' | 'disabled' | 'enabled' | 'requires-approval';

export type UpdateStatus =
  | { phase: 'unavailable' | 'idle' | 'current' | 'checking' }
  | { phase: 'downloading'; version: string; percent: number }
  | { phase: 'verifying' | 'ready' | 'installing'; version: string }
  | { phase: 'error'; reason: 'install' | 'disk' | 'invalid' | 'permissions' | 'check' | 'save' };

export interface DesktopBridge {
  getUpdateStatus(): Promise<UpdateStatus>;
  onUpdateStatus(callback: (status: UpdateStatus) => void): () => void;
  checkForUpdates(): Promise<void>;
  reviewUpdate(): Promise<void>;
  openReleases(): Promise<void>;
  setUpdateBusy(busy: boolean): void;
  onPrepareUpdate(callback: () => boolean): () => void;
  supportsSystemAudio: boolean;
  getSystemIdleSeconds(): Promise<number>;
  getLoginItemStatus(): Promise<LoginItemStatus>;
  setLoginItemEnabled(enabled: boolean): Promise<LoginItemStatus>;
  connectRealtime(request: {
    id: string;
    sdp: string;
    persona: PersonaId;
    petName: string;
    personaDescription: string;
    locale?: AppLocale;
    customMotions?: Array<{ id: string; name: string; format: string; description?: string }>;
  }): Promise<string>;
  stopRealtimeConnection(id: string): void;
  getAiSettings(): Promise<AiSettings>;
  saveAiSettings(settings: AiSettingsDraft): Promise<AiSettings>;
  fetchModels(provider: {
    id?: string;
    protocol: ProviderProtocol;
    baseUrl: string;
    apiKey?: string;
  }): Promise<string[]>;
  chat(request: {
    message: string;
    requestId: string;
    preferredSkill?: AgentSkillRun;
    historyRevision?: number;
    lastMemoryId?: string;
    persona: PersonaId;
    petName?: string;
    personaDescription?: string;
    locale?: AppLocale;
    enabledServers: string[];
    externalTools?: Array<{
      serverId: string;
      serverName: string;
      name: string;
      description: string;
      inputSchema?: Record<string, unknown>;
    }>;
    history: Pick<ChatMessage, 'role' | 'text'>[];
    context: Record<string, unknown>;
  }): Promise<CompanionChatReply>;
  checkChatContext(context: ChatContext): Promise<boolean>;
  clearCompanionConversation(): Promise<void>;
  reactToInteraction(request: {
    event: 'pat_head' | 'poke' | 'edge' | 'idle';
    persona: PersonaId;
    petName?: string;
    personaDescription?: string;
    locale?: AppLocale;
    behaviorSummary?: string;
    edgeSides?: DesktopEdge[];
  }): Promise<AiReply>;
  specialGreeting(request: {
    occasionName: string;
    occasionType: 'holiday' | 'custom' | 'care';
    dateLabel: string;
    isComfort: boolean;
    persona: PersonaId;
    petName?: string;
    personaDescription?: string;
    locale?: AppLocale;
    behaviorSummary?: string;
  }): Promise<AiReply>;
  analyzeHabits(request: {
    persona: PersonaId;
    petName?: string;
    personaDescription?: string;
    locale?: AppLocale;
    behaviorSummary: string;
    recentMessages?: Pick<ChatMessage, 'role' | 'text'>[];
  }): Promise<{
    summary: string;
    insights: Array<{ category: 'habit' | 'feedback' | 'preference'; note: string }>;
  }>;
  commentary(request: {
    trackTitle: string;
    genre: string;
    bpm: number;
    persona: PersonaId;
    petName?: string;
    personaDescription?: string;
    locale?: AppLocale;
  }): Promise<AiReply>;
  generateImage(prompt: string, context?: ChatContext): Promise<GeneratedImage>;
  generateSpeech(request: {
    text: string;
    voice?: string;
    format?: 'mp3' | 'wav' | 'opus';
  }): Promise<GeneratedAudio>;
  transcribeAudio(request: { id: string; base64: string; mime: string }): Promise<{ text: string }>;
  cancelTranscription(id: string): void;
  probeMcp(target: string | {
    transport: 'http' | 'stdio';
    endpoint?: string;
    headers?: Record<string, string>;
    command?: string;
    args?: string[];
  }): Promise<{
    ok: boolean;
    message?: string;
    error?: string;
    tools?: Array<{
      name: string;
      description: string;
      requiresApproval: boolean;
      inputSchema?: Record<string, unknown>;
    }>;
  }>;
  callMcpTool(request: {
    server: {
      transport: 'http' | 'stdio';
      endpoint?: string;
      headers?: Record<string, string>;
      command?: string;
      args?: string[];
    };
    toolName: string;
    args: Record<string, unknown>;
    chatContext?: ChatContext;
  }): Promise<string>;
  runCompanionSkill(request: {
    requestId: string;
    endpoint: string;
    toolName: string;
    args: Record<string, unknown>;
  }): Promise<{ actions?: unknown }>;
  cancelCompanionSkill(requestId: string): void;
  listAgentSkills(): Promise<AgentSkillEntry[]>;
  previewAgentSkill(kind: 'file' | 'folder'): Promise<AgentSkillPreview | null>;
  installAgentSkill(token: string): Promise<void>;
  discardAgentSkillPreview(token: string): void;
  updateAgentSkill(request: AgentSkillRun & { action: 'toggle' | 'rollback' | 'uninstall'; hash?: string }): Promise<void>;
  readAgentSkillDraft(id: string): Promise<AgentSkillDraft & { instructions: string; previousInstructions: string }>;
  reviewAgentSkillDraft(request: { id: string; draftId: string; action: 'accept' | 'dismiss' }): Promise<void>;
  listDiaryFacts(request: { query: string; offset: number }): Promise<{ items: DiaryFact[]; previousOffset: number | null; nextOffset: number | null }>;
  saveDiaryFact(request: { id?: string; text: string }): Promise<DiaryFact>;
  deleteDiaryFact(id: string): Promise<boolean>;
  clearDiary(): Promise<void>;
  exportDiary(): Promise<boolean>;
  getOrganizerStatus(): Promise<OrganizerStatus>;
  saveOrganizerPreferences(request: { enabled: boolean; intervalHours: OrganizerInterval }): Promise<OrganizerStatus>;
  organizeDiaryNow(): Promise<void>;
  reviewDiaryCandidate(request: { id: string; action: 'accept' | 'dismiss'; text?: string }): Promise<DiaryFact | null>;
  getChatter(): Promise<ChatterLibrary>;
  editChatter(value: ChatterEdit | { id: string; remove: true; version: number }): Promise<void>;
  restoreChatter(version: number): Promise<void>;
  setChatterEnabled(enabled: boolean): Promise<void>;
  suggestChatter(value: ChatterProposal): Promise<number>;
  recordChatterInteraction(value: Pick<ChatterLine, 'persona' | 'category'>): void;
  getFileSkill(): Promise<{ root: string | null }>;
  chooseFileSkillRoot(): Promise<{ root: string | null }>;
  revokeFileSkillRoot(): Promise<{ root: string | null }>;
  prepareFileAction(input: { name: string; args: Record<string, unknown>; context: ChatContext }): Promise<{ result: string } | { token: string; summary: string }>;
  confirmFileAction(token: string): Promise<string>;
  discardFileAction(token: string): void;
  listMotions(): Promise<MotionLibrary>;
  readMotion(id: string): Promise<MotionContent>;
  importMotion(value: MotionImport): Promise<MotionEntry>;
  deleteMotion(id: string): Promise<void>;
  saveDanceSequence(value: SequenceDraft & { id?: string; revision?: string }): Promise<DanceSequence>;
  deleteDanceSequence(value: Pick<DanceSequence, 'id' | 'revision'>): Promise<void>;
  generateAiMotion(value: { description: string; locale?: AppLocale }): Promise<MotionImport>;
  composeAiChoreography(value: {
    description: string;
    locale?: AppLocale;
    catalog: Array<{ id: string; label: string; tag?: string }>;
  }): Promise<SequenceDraft>;
  onCompanionChanged(callback: (area: CompanionChange) => void): () => void;
  listCustomAvatars(): Promise<CustomAvatarEntry[]>;
  saveCustomAvatar(payload: { fileName: string; bytes: Uint8Array }): Promise<{
    entry: CustomAvatarEntry;
    items: CustomAvatarEntry[];
  }>;
  readCustomAvatar(id: string): Promise<{ entry: CustomAvatarEntry; bytes: Uint8Array }>;
  setCustomAvatarQuarterTurns(input: { id: string; quarterTurns: number }): Promise<CustomAvatarEntry[]>;
  removeCustomAvatar(id: string): Promise<CustomAvatarEntry[]>;
  getInfo(): Promise<{ chatShortcut: string | null; version: string; platform: string }>;
  ready(): Promise<boolean>;
  onExitRequested(callback: () => void): () => void;
  finishExit(): void;
  showPanel(): void;
  showMenu(): void;
  resetPosition(): void;
  setInteractive(value: boolean): void;
  setAwake(value: boolean): void;
  setCompanionName(name: string): void;
  setLocale(value: AppLocale): void;
  setPetLayout(layout: PetLayoutRequest): void;
  setConcertMode(value: boolean): void;
  setRoamEnabled(value: boolean): void;
  setAlwaysOnTop(value: boolean): void;
  onToggleAlwaysOnTop(callback: () => void): () => void;
  onConcertMode(callback: (enabled: boolean) => void): () => void;
  onWalkDirection(callback: (direction: number | null) => void): () => void;
  startDrag(): void;
  endDrag(dropped: boolean): void;
  setSystemAudioEnabled(value: boolean): void;
  onSystemAudioStatus(callback: (status: SystemAudioStatus) => void): () => void;
  onSystemAudioFrame(callback: (frame: SystemSpectrum) => void): () => void;
  onCursor(callback: (point: DesktopCursor) => void): () => void;
  onPanelVisibility(callback: (visible: boolean) => void): () => void;
  onResume(callback: () => void): () => void;
  onSuspend(callback: () => void): () => void;
  startWakeDetector(value: { id: string; word: WakeWord }): Promise<boolean>;
  sendWakeFrame(id: string, samples: Float32Array): void;
  stopWakeDetector(id: string): void;
  onWakeDetection(callback: (detection: WakeDetection) => void): () => void;
  onOpenPanel(callback: (tab?: PanelTab) => void): () => void;
  onToggleChat(callback: (open: boolean) => void): () => void;
  onToggleSleep(callback: () => void): () => void;
  onEdgeState(callback: (state: DesktopEdgeState) => void): () => void;
  onDragFinished(callback: (state: DesktopEdgeState) => void): () => void;
}

declare global {
  interface Window {
    terpsi: DesktopBridge;
  }
}
