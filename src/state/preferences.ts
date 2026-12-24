import { clampPetScale } from '../../desktop/pet-layout.mjs';
import { detectSystemLocale, normalizeLocale, type AppLocale } from '../i18n/types';
import { DEFAULT_MCP_SERVERS } from '../engine/mcpManager';
import { EXTERNAL_SKILL_PREFIX, isSkillPackageVersion, MAX_EXTERNAL_SKILLS, parseSkillHost, type CompanionSkillStates } from '../engine/skills';
import type { PanelTab, WakeWord } from '../desktop';
import { sanitizePaletteOverride } from '../scene/avatarPalettes';
import { BACKDROPS } from '../scene/backdrops';
import { resolveBuiltInAvatarId } from '../types/terpsi';
import type {
  AvatarPalette,
  BackdropId,
  BuiltInAvatarId,
  McpServerConfig,
  PersonaId,
  ProceduralAvatarId,
  ReminderItem,
  SpecialDateItem,
} from '../types/terpsi';

/**
 * Every user preference lives in one versioned document. Keeping the schema in
 * one place means validation, migration and reset behaviour cannot drift apart
 * between the pet window and the control panel.
 */
export interface Preferences {
  version: 2;
  locale: AppLocale;
  petName: string;
  avatarId: BuiltInAvatarId;
  activeCustomAvatarId: string | null;
  avatarPalettes: Partial<Record<ProceduralAvatarId, Partial<AvatarPalette>>>;
  backdropId: BackdropId;
  petScale: number;
  showVisualizer: boolean;
  roamEnabled: boolean;
  alwaysOnTop: boolean;
  persona: PersonaId;
  personaDescription: string;
  mcpServers: McpServerConfig[];
  companionSkills: CompanionSkillStates;
  quietCompanion: boolean;
  safetyMode: boolean;
  reminders: ReminderItem[];
  customSpecialDates: SpecialDateItem[];
  preferSystemAudio: boolean;
  autoSpeakReplies: boolean;
  speechVoice: string;
  voiceWakeEnabled: boolean;
  voiceWakeWord: WakeWord;
  voiceWakeMode: 'ordinary' | 'realtime';
  concertSequenceId: string | null;
  enableAiProactive: boolean;
  lastTab: PanelTab;
}

export const DEFAULT_PREFERENCES: Preferences = {
  version: 2,
  locale: detectSystemLocale(),
  petName: 'Terpsi',
  avatarId: 'lacrimosa',
  activeCustomAvatarId: null,
  avatarPalettes: {},
  backdropId: 'studio-dusk',
  petScale: 1,
  showVisualizer: true,
  roamEnabled: false,
  alwaysOnTop: true,
  persona: 'muse',
  personaDescription: '',
  mcpServers: DEFAULT_MCP_SERVERS,
  companionSkills: { realtime: false, hourly: false, stretch: false },
  quietCompanion: false,
  safetyMode: true,
  reminders: [],
  customSpecialDates: [],
  preferSystemAudio: true,
  autoSpeakReplies: false,
  speechVoice: 'alloy',
  voiceWakeEnabled: false,
  voiceWakeWord: '你好搭子',
  voiceWakeMode: 'ordinary',
  concertSequenceId: 'sequence-street-showcase',
  enableAiProactive: true,
  lastTab: 'persona',
};

export const PREFERENCES_STORAGE_KEY = 'terpsi.preferences.v2';
export { clampPetScale, MAX_PET_SCALE, MIN_PET_SCALE } from '../../desktop/pet-layout.mjs';

const LEGACY_AVATARS: Record<ProceduralAvatarId, BuiltInAvatarId> = {
  lyra: 'lacrimosa',
  nova: 'shibahu',
  mochi: 'hitori',
};
const LEGACY_AVATAR_IDS = Object.keys(LEGACY_AVATARS) as ProceduralAvatarId[];
const BACKDROP_IDS = BACKDROPS.map(({ id }) => id);
const PERSONA_IDS: readonly PersonaId[] = ['muse', 'assistant', 'tsundere', 'energetic', 'chill', 'custom'];
const PANEL_TABS: readonly PanelTab[] = ['persona', 'appearance', 'motions', 'music', 'mcp', 'ai', 'memory', 'security', 'about'];
const TRANSPORTS: readonly McpServerConfig['transport'][] = ['builtin', 'http', 'stdio'];

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

function readAvatarId(value: unknown): BuiltInAvatarId | undefined {
  if (isOneOf(value, LEGACY_AVATAR_IDS)) return LEGACY_AVATARS[value];
  return resolveBuiltInAvatarId(value);
}

function sanitizeMcpServer(value: unknown): McpServerConfig | null {
  if (!isRecord(value)) return null;
  const { id, name, transport, enabled, endpoint, command, args, description, tools, status } = value;
  if (typeof id !== 'string' || !id.trim() || id.length > 64) return null;
  if (!isOneOf(transport, TRANSPORTS)) return null;
  const toolList = Array.isArray(tools)
    ? tools.flatMap((tool) => {
      if (!isRecord(tool) || typeof tool.name !== 'string' || !tool.name) return [];
      const schema = isRecord(tool.inputSchema) ? tool.inputSchema : undefined;
      return [{
        name: tool.name.slice(0, 96),
        description: typeof tool.description === 'string' ? tool.description.slice(0, 240) : '',
        requiresApproval: tool.requiresApproval === true,
        ...(schema ? { inputSchema: schema } : {}),
      }];
    })
    : [];
  const rawHeaders = isRecord(value.headers)
    ? Object.fromEntries(
      Object.entries(value.headers)
        .filter(([k, v]) => typeof k === 'string' && k.trim() && typeof v === 'string')
        .slice(0, 12)
        .map(([k, v]) => [k.trim().slice(0, 64), (v as string).slice(0, 1024)]),
    )
    : undefined;
  const skillVersion = id.startsWith(EXTERNAL_SKILL_PREFIX) && transport === 'http' && isSkillPackageVersion(value.skillVersion)
    ? value.skillVersion : undefined;
  let skillHost;
  if (skillVersion && value.skillHost !== undefined) {
    if (!isRecord(value.skillHost) || typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return null;
    try {
      skillHost = parseSkillHost(value.skillHost.capabilities, value.skillHost);
    } catch {
      return null;
    }
  }
  return {
    id: id.slice(0, 64),
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : id.slice(0, 80),
    ...(skillVersion ? { skillVersion } : {}),
    ...(skillHost ? { skillHost } : {}),
    transport,
    enabled: typeof enabled === 'boolean' ? enabled : true,
    ...(typeof endpoint === 'string' && endpoint ? { endpoint: endpoint.slice(0, 2048) } : {}),
    ...(rawHeaders && Object.keys(rawHeaders).length > 0 ? { headers: rawHeaders } : {}),
    ...(typeof command === 'string' && command ? { command: command.slice(0, 512) } : {}),
    ...(Array.isArray(args) ? { args: args.filter((arg): arg is string => typeof arg === 'string').slice(0, 64) } : {}),
    description: typeof description === 'string' ? description.slice(0, 240) : '',
    tools: toolList,
    status: status === 'connected' || status === 'disabled' || status === 'error' ? status : transport === 'builtin' ? 'connected' : 'disabled',
  };
}

function sanitizeMcpServers(value: unknown): McpServerConfig[] {
  const defaults = () => DEFAULT_PREFERENCES.mcpServers.map((server) => ({ ...server, tools: [...server.tools] }));
  if (!Array.isArray(value)) return defaults();
  const seen = new Set<string>();
  const servers = value.flatMap((entry) => {
    const server = sanitizeMcpServer(entry);
    if (!server || seen.has(server.id)) return [];
    seen.add(server.id);
    return [server];
  });
  const savedBuiltins = new Map(servers.filter((server) => server.transport === 'builtin').map((server) => [server.id, server.enabled]));
  const legacyMusicEnabled = savedBuiltins.get('music-dj-control');
  const builtins = defaults().map((server) => ({
    ...server,
    enabled: savedBuiltins.get(server.id)
      ?? (server.id === 'avatar-actions' || server.id === 'image-generation' ? legacyMusicEnabled : undefined)
      ?? server.enabled,
  }));
  const reserved = new Set(builtins.map((server) => server.id));
  const external = servers.filter((server) => server.transport !== 'builtin' && !reserved.has(server.id));
  return [...builtins, ...external.slice(0, MAX_EXTERNAL_SKILLS)];
}

function sanitizeReminders(value: unknown): ReminderItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const { id, title, createdAt, triggerAt, triggered, dismissed } = entry;
    if (typeof id !== 'string' || !id || typeof title !== 'string' || !title.trim()) return [];
    if (!Number.isFinite(triggerAt)) return [];
    return [{
      id: id.slice(0, 64),
      title: title.trim().slice(0, 120),
      createdAt: Number.isFinite(createdAt) ? Number(createdAt) : Date.now(),
      triggerAt: Number(triggerAt),
      triggered: triggered === true,
      dismissed: dismissed === true,
    }];
  }).slice(0, 200);
}

function sanitizeString(value: unknown, maxLength: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed || fallback;
}

function sanitizeSpecialDates(value: unknown): SpecialDateItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const { id, title, monthDay } = entry;
    if (typeof id !== 'string' || !id || typeof title !== 'string' || !title.trim()) return [];
    if (typeof monthDay !== 'string' || !/^\d{2}-\d{2}$/.test(monthDay)) return [];
    return [{ id: id.slice(0, 64), title: title.trim().slice(0, 40), monthDay }];
  }).slice(0, 32);
}

function sanitizeAvatarPalettes(
  value: unknown,
): Preferences['avatarPalettes'] {
  if (!isRecord(value)) return {};
  const out: Preferences['avatarPalettes'] = {};
  for (const id of LEGACY_AVATAR_IDS) {
    if (value[id] !== undefined) {
      const cleaned = sanitizePaletteOverride(value[id]);
      if (Object.keys(cleaned).length > 0) out[id] = cleaned;
    }
  }
  return out;
}

/**
 * Coerces any untrusted shape (old localStorage layout, hand edited JSON) into
 * a complete, valid preferences document. Unknown fields are dropped and each
 * field falls back independently, so one corrupt value never wipes the rest.
 */
export function sanitizePreferences(value: unknown, fallback: Preferences = DEFAULT_PREFERENCES): Preferences {
  if (!isRecord(value)) return { ...fallback, mcpServers: sanitizeMcpServers(fallback.mcpServers), reminders: [...fallback.reminders] };
  const skills = isRecord(value.companionSkills) ? value.companionSkills : {};
  const companionSkills = {
    realtime: typeof skills.realtime === 'boolean' ? skills.realtime : fallback.companionSkills.realtime,
    hourly: typeof skills.hourly === 'boolean' ? skills.hourly : fallback.companionSkills.hourly,
    stretch: typeof skills.stretch === 'boolean' ? skills.stretch : fallback.companionSkills.stretch,
  };
  const sameSkills = companionSkills.realtime === fallback.companionSkills.realtime
    && companionSkills.hourly === fallback.companionSkills.hourly && companionSkills.stretch === fallback.companionSkills.stretch;
  return {
    version: 2,
    locale: 'locale' in value ? normalizeLocale(value.locale, fallback.locale) : fallback.locale,
    petName: sanitizeString(value.petName, 32, fallback.petName),
    avatarId: readAvatarId(value.avatarId) ?? fallback.avatarId,
    activeCustomAvatarId: !Object.hasOwn(value, 'activeCustomAvatarId') ? fallback.activeCustomAvatarId
      : typeof value.activeCustomAvatarId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(value.activeCustomAvatarId.trim())
        ? value.activeCustomAvatarId.trim() : null,
    avatarPalettes: 'avatarPalettes' in value && value.avatarPalettes !== fallback.avatarPalettes
      ? sanitizeAvatarPalettes(value.avatarPalettes) : fallback.avatarPalettes,
    backdropId: isOneOf(value.backdropId, BACKDROP_IDS) ? value.backdropId : fallback.backdropId,
    petScale: clampPetScale(value.petScale, fallback.petScale),
    showVisualizer: typeof value.showVisualizer === 'boolean' ? value.showVisualizer : fallback.showVisualizer,
    roamEnabled: typeof value.roamEnabled === 'boolean' ? value.roamEnabled : fallback.roamEnabled,
    alwaysOnTop: typeof value.alwaysOnTop === 'boolean' ? value.alwaysOnTop : fallback.alwaysOnTop,
    persona: isOneOf(value.persona, PERSONA_IDS) ? value.persona : fallback.persona,
    personaDescription: typeof value.personaDescription === 'string'
      ? value.personaDescription.trim().slice(0, 2500)
      : fallback.personaDescription,
    mcpServers: 'mcpServers' in value && value.mcpServers !== fallback.mcpServers
      ? sanitizeMcpServers(value.mcpServers) : fallback.mcpServers,
    companionSkills: sameSkills ? fallback.companionSkills : companionSkills,
    quietCompanion: typeof value.quietCompanion === 'boolean' ? value.quietCompanion : fallback.quietCompanion,
    safetyMode: typeof value.safetyMode === 'boolean' ? value.safetyMode : fallback.safetyMode,
    reminders: 'reminders' in value && value.reminders !== fallback.reminders ? sanitizeReminders(value.reminders) : fallback.reminders,
    customSpecialDates: 'customSpecialDates' in value && value.customSpecialDates !== fallback.customSpecialDates
      ? sanitizeSpecialDates(value.customSpecialDates) : fallback.customSpecialDates,
    preferSystemAudio: typeof value.preferSystemAudio === 'boolean' ? value.preferSystemAudio : fallback.preferSystemAudio,
    autoSpeakReplies: typeof value.autoSpeakReplies === 'boolean' ? value.autoSpeakReplies : fallback.autoSpeakReplies,
    speechVoice: sanitizeString(value.speechVoice, 64, fallback.speechVoice),
    voiceWakeEnabled: typeof value.voiceWakeEnabled === 'boolean' ? value.voiceWakeEnabled : fallback.voiceWakeEnabled,
    voiceWakeWord: (() => {
      const cleaned = sanitizeString(value.voiceWakeWord, 24, '').replace(/[\r\n@]+/g, '').replace(/\s+/g, ' ').trim();
      return cleaned.length >= 2 ? cleaned : fallback.voiceWakeWord;
    })(),
    voiceWakeMode: isOneOf(value.voiceWakeMode, ['ordinary', 'realtime'] as const) ? value.voiceWakeMode : fallback.voiceWakeMode,
    concertSequenceId: value.concertSequenceId === null ? null
      : typeof value.concertSequenceId === 'string' && /^sequence-[a-z\d-]{4,48}$/.test(value.concertSequenceId)
        ? value.concertSequenceId : fallback.concertSequenceId,
    enableAiProactive: typeof value.enableAiProactive === 'boolean' ? value.enableAiProactive : fallback.enableAiProactive,
    lastTab: isOneOf(value.lastTab, PANEL_TABS)
      ? value.lastTab
      : value.lastTab === 'settings' || value.lastTab === 'avatar'
        ? 'persona'
        : fallback.lastTab,
  };
}

function readJson(storage: StorageLike, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Reads the pre-2.0 key/value layout. Each legacy key is optional and parsed
 * leniently because the old pet-scale entry was stored as a raw number string
 * while every other entry was JSON encoded.
 */
export function migrateLegacyPreferences(storage: StorageLike): Preferences {
  const candidates: Partial<Preferences> = {};
  const avatar = readAvatarId(readJson(storage, 'terpsi_avatar_v1'));
  if (avatar) candidates.avatarId = avatar;
  const backdrop = readJson(storage, 'terpsi_lighting_v1');
  if (isOneOf(backdrop, BACKDROP_IDS)) candidates.backdropId = backdrop;
  const persona = readJson(storage, 'terpsi_persona_v1');
  if (isOneOf(persona, PERSONA_IDS)) candidates.persona = persona;

  try {
    const rawScale = storage.getItem('terpsi_pet_scale_v1');
    if (rawScale !== null) candidates.petScale = clampPetScale(rawScale);
  } catch {
    // ignore storage access failures
  }

  const visualizer = readJson(storage, 'terpsi_visualizer_v1');
  if (typeof visualizer === 'boolean') candidates.showVisualizer = visualizer;
  const safety = readJson(storage, 'terpsi_tool_confirmation_v1');
  if (typeof safety === 'boolean') candidates.safetyMode = safety;
  const preferSystem = readJson(storage, 'terpsi_system_audio_v1');
  if (typeof preferSystem === 'boolean') candidates.preferSystemAudio = preferSystem;
  const mcp = readJson(storage, 'terpsi_mcp_v1');
  if (mcp !== undefined) candidates.mcpServers = sanitizeMcpServers(mcp);
  const reminders = readJson(storage, 'terpsi_reminders_v1');
  if (reminders !== undefined) candidates.reminders = sanitizeReminders(reminders);

  return sanitizePreferences(candidates);
}

export function loadPreferences(storage: StorageLike | undefined = getLocalStorage()): Preferences {
  if (!storage) return sanitizePreferences(DEFAULT_PREFERENCES);
  try {
    const raw = storage.getItem(PREFERENCES_STORAGE_KEY);
    if (raw !== null) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return migrateLegacyPreferences(storage);
      }
      return sanitizePreferences(parsed);
    }
    return migrateLegacyPreferences(storage);
  } catch {
    return sanitizePreferences(DEFAULT_PREFERENCES);
  }
}

export function savePreferences(preferences: Preferences, storage: StorageLike | undefined = getLocalStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(sanitizePreferences(preferences)));
    return true;
  } catch {
    // Storage can be unavailable (private mode, quota); preferences stay in memory.
    return false;
  }
}

export function writePreferences(preferences: Preferences, storage: StorageLike | undefined = getLocalStorage()): void {
  savePreferences(preferences, storage);
}

function getLocalStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
