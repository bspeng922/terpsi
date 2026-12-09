import { translateText } from '../i18n';
import type { McpServerConfig, SkillCapability, SkillEvent, SkillHostConfig } from '../types/terpsi';

export const REMINDER_SKILL = 'desktop-reminders';
export const COMPANION_SETTINGS_SKILL = 'companion-settings';
export const EXTERNAL_SKILL_PREFIX = 'skill.';
export const MAX_EXTERNAL_SKILLS = 30;

export const SKILL_CAPABILITY_LABELS: Record<SkillCapability, string> = {
  'mcp.tools': 'Provide tools to chat',
  'companion.state': 'Read companion name and runtime state',
  'companion.motion': 'Trigger avatar actions and expressions',
  'companion.bubble': 'Display speech bubbles',
  'companion.speech': 'Speak skill messages aloud',
  'companion.reminders': 'Add desktop reminders',
  'companion.appearance': 'Switch built-in avatars',
  'companion.music': 'Play or pause current music source',
  'companion.chatter.read': 'Read personalized chatter lines',
  'companion.chatter.suggest': 'Suggest chatter lines for auto-adoption',
};

export const SKILL_EVENT_LABELS: Record<SkillEvent['type'], string> = {
  interaction: 'avatar clicks and drags',
  'music-changed': 'music playback changes',
  'concert-changed': 'fullscreen concert enter/exit',
  'awake-changed': 'sleep or wake transitions',
  'reminder-due': 'due reminders',
  'chatter.updated': 'chatter library updates',
};

export function parseSkillHost(capabilities: unknown, companion: unknown): SkillHostConfig {
  if (!Array.isArray(capabilities) || !capabilities.length || capabilities.some((cap) =>
    typeof cap !== 'string' || !Object.hasOwn(SKILL_CAPABILITY_LABELS, cap))) {
    throw new Error(translateText('Declare supported capabilities such as mcp.tools or companion.motion.'));
  }
  if (companion !== undefined && (!companion || typeof companion !== 'object' || Array.isArray(companion))) {
    throw new Error(translateText('companion must be an object.'));
  }
  const { eventTool, events = [] } = (companion ?? {}) as Record<string, unknown>;
  if (eventTool !== undefined && (typeof eventTool !== 'string' || !/^[A-Za-z0-9_.-]{1,96}$/.test(eventTool))) {
    throw new Error(translateText('Specify a valid MCP tool name in companion.eventTool.'));
  }
  if (!Array.isArray(events) || events.some((event) => typeof event !== 'string' || !Object.hasOwn(SKILL_EVENT_LABELS, event))) {
    throw new Error(translateText('companion.events contains an unknown event.'));
  }
  if (!eventTool && (events.length || capabilities.some((cap) => cap !== 'mcp.tools'))) {
    throw new Error(translateText('companion.eventTool is required when subscribing to events or companion capabilities.'));
  }
  if (eventTool && !capabilities.some((cap) => cap !== 'mcp.tools')) {
    throw new Error(translateText('Event tool requires at least one companion capability.'));
  }
  if (events.includes('chatter.updated') && !capabilities.includes('companion.chatter.read')) {
    throw new Error(translateText('Subscribing to chatter.updated requires companion.chatter.read.'));
  }
  return {
    capabilities: [...new Set<SkillCapability>(capabilities)],
    ...(typeof eventTool === 'string' ? { eventTool } : {}),
    events: [...new Set<SkillEvent['type']>(events)],
  };
}

export function getSkillChatTools(skill: McpServerConfig) {
  if (!skill.skillHost) return skill.tools;
  if (!skill.skillHost.capabilities.includes('mcp.tools')) return [];
  return skill.tools.filter((tool) => tool.name !== skill.skillHost?.eventTool);
}

export const COMPANION_SKILLS = {
  realtime: { name: 'Live Voice', description: 'Open the microphone for an interruptible live voice conversation.' },
  hourly: { name: 'Hourly Chime', description: 'Share a brief friendly time check at the top of each hour.' },
  stretch: { name: 'Stretch Break', description: 'Remind you to stretch after about 45 minutes of active computer use.' },
} as const;

export type CompanionSkillId = keyof typeof COMPANION_SKILLS;
export type CompanionSkillStates = Record<CompanionSkillId, boolean>;

export function isSkillPackageVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value);
}

export function parseSkillPackage(json: string): McpServerConfig {
  if (json.length > 65_536) throw new Error(translateText('Skill package exceeds 64 KB.'));
  let manifest;
  try {
    manifest = JSON.parse(json.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(translateText('Skill package must be a valid JSON file.'));
  }
  if (manifest?.apiVersion !== 1) throw new Error(translateText('This skill library supports apiVersion 1.'));
  const { id, name, version, description, capabilities, companion, mcp } = manifest;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,47}$/.test(id)) {
    throw new Error(translateText('Skill ID must be 3-48 lowercase letters, numbers, dots, underscores, or hyphens.'));
  }
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || !isSkillPackageVersion(version)) {
    throw new Error(translateText('Provide a skill name and version such as 1.0.0.'));
  }
  const skillHost = parseSkillHost(capabilities, companion);
  let endpoint: URL;
  try {
    if (typeof mcp?.url !== 'string' || mcp.url.length > 2048) throw new Error();
    endpoint = new URL(mcp.url);
  } catch {
    throw new Error(translateText('Provide a valid URL in mcp.url.'));
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.hash) {
    throw new Error(translateText('Skill packages require an HTTPS MCP URL without credentials or hash.'));
  }
  return {
    id: EXTERNAL_SKILL_PREFIX + id,
    name: name.trim(),
    skillVersion: version,
    skillHost,
    description: typeof description === 'string' ? description.trim().slice(0, 240) : '',
    transport: 'http',
    endpoint: endpoint.href,
    enabled: false,
    status: 'disabled',
    tools: [],
  };
}

export function awakeSkillText(name: string) {
  return translateText('Awakened skill "{name}".', { name });
}

export function restingSkillText(name: string) {
  return translateText('"{name}" is now resting.', { name });
}
