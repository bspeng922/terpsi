import { ALL_ACTION_IDS } from '../scene/presetActions';
import { resolveBuiltInAvatarId, type ActionType, type AvatarId, type BuiltInAvatarId, type EmotionType, type SkillCapability } from '../types/terpsi';
import { EMOTION_IDS } from './emotionParser';
import type { ChatterProposal } from '../desktop';
import { CHATTER_CATEGORIES } from './chatter/bankBuilder';
import { PERSONA_PRESETS } from './chatter/personas';

export interface SkillCompanionState {
  name: string;
  avatarId: AvatarId;
  awake: boolean;
  concert: boolean;
  musicPlaying: boolean;
  voiceActive: boolean;
}

const ACTION_IDS: readonly ActionType[] = ['none', ...ALL_ACTION_IDS];

export type SkillCommand =
  | { type: 'motion'; action: ActionType; emotion: EmotionType; seconds: number }
  | { type: 'dance-play'; id: string }
  | { type: 'bubble' | 'speech'; text: string }
  | { type: 'reminder'; title: string; delaySeconds: number }
  | { type: 'appearance'; avatarId: BuiltInAvatarId }
  | { type: 'music'; action: 'play' | 'pause' }
  | { type: 'chatter-suggest'; proposal: ChatterProposal };

const COMMAND_CAPABILITIES: Record<SkillCommand['type'], SkillCapability> = {
  motion: 'companion.motion',
  'dance-play': 'companion.motion',
  bubble: 'companion.bubble',
  speech: 'companion.speech',
  reminder: 'companion.reminders',
  appearance: 'companion.appearance',
  music: 'companion.music',
  'chatter-suggest': 'companion.chatter.suggest',
};

function isChoice<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === 'string' && choices.some((choice) => choice === value);
}

function readText(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

export function readSkillCommands(raw: unknown, capabilities: readonly SkillCapability[]): SkillCommand[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 8) throw new Error('技能响应的 actions 需要是最多包含 8 条指令的数组。');
  return raw.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('技能指令需要是对象。');
    const { type, action, emotion, seconds, text, title, delaySeconds, avatarId, persona, category, id, reason } = entry as Record<string, unknown>;
    if (typeof type !== 'string' || !Object.hasOwn(COMMAND_CAPABILITIES, type)) throw new Error('技能返回了未知指令。');
    if (!capabilities.includes(COMMAND_CAPABILITIES[type as SkillCommand['type']])) throw new Error(`技能没有获得 ${type} 指令的能力。`);
    switch (type) {
      case 'motion': {
        const move = action ?? 'none';
        const face = emotion ?? 'neutral';
        const duration = seconds ?? 2.5;
        if (isChoice(move, ACTION_IDS) && isChoice(face, EMOTION_IDS) && typeof duration === 'number' && Number.isFinite(duration)) {
          return { type, action: move, emotion: face, seconds: Math.max(0.2, Math.min(10, duration)) };
        }
        break;
      }
      case 'dance-play':
        if (typeof id === 'string' && /^(?:dance_[a-z_]+|(?:motion|sequence)-[a-z\d-]{4,48})$/.test(id)) return { type, id };
        break;
      case 'bubble':
      case 'speech': {
        const message = readText(text, 600);
        if (message) return { type, text: message };
        break;
      }
      case 'reminder': {
        const reminderTitle = readText(title, 120);
        if (reminderTitle && typeof delaySeconds === 'number' && Number.isFinite(delaySeconds) && delaySeconds > 0) {
          return { type, title: reminderTitle, delaySeconds };
        }
        break;
      }
      case 'appearance': {
        const id = resolveBuiltInAvatarId(avatarId);
        if (id) return { type, avatarId: id };
        break;
      }
      case 'music':
        if (action === 'play' || action === 'pause') return { type, action };
        break;
      case 'chatter-suggest': {
        const line = readText(text, 81);
        if (line && line.length <= 80 && isChoice(category, CHATTER_CATEGORIES)
          && isChoice(persona, PERSONA_PRESETS.map((preset) => preset.id)) && (id === undefined || typeof id === 'string')) {
          return { type, proposal: { persona, category, text: line, id, reason: readText(reason, 120) } };
        }
        break;
      }
    }
    throw new Error(`技能返回的 ${type} 指令参数无效。`);
  });
}
