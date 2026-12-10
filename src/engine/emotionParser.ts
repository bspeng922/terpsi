import { ALL_ACTION_IDS } from '../scene/presetActions';
import type { ActionType, EmotionType } from '../types/terpsi';

export const EMOTION_IDS: readonly EmotionType[] = [
  'neutral',
  'happy',
  'excited',
  'shy',
  'surprised',
  'thinking',
  'sleepy',
  'wink',
];
const VALID_EMOTIONS = new Set(EMOTION_IDS);

const VALID_ACTIONS = new Set<ActionType>(['none', ...ALL_ACTION_IDS]);

export interface ParsedAiResponse {
  cleanText: string;
  emotion: EmotionType;
  action: ActionType;
}

const EMOTION_TAG_RE = /[\[【]\s*emotion\s*[:：]\s*([a-z0-9_-]+)\s*[\]】]/gi;
const ACTION_TAG_RE = /[\[【]\s*action\s*[:：]\s*([a-z0-9_-]+)\s*[\]】]/gi;

export function parseEmotionActionTags(rawText: string): ParsedAiResponse {
  let emotion: EmotionType = 'happy';
  let action: ActionType = 'none';

  const emotionMatches = [...rawText.matchAll(EMOTION_TAG_RE)];
  if (emotionMatches.length > 0) {
    const candidate = emotionMatches[emotionMatches.length - 1][1].toLowerCase().replace(/-/g, '_') as EmotionType;
    if (VALID_EMOTIONS.has(candidate)) {
      emotion = candidate;
    }
  }

  const actionMatches = [...rawText.matchAll(ACTION_TAG_RE)];
  if (actionMatches.length > 0) {
    const candidate = actionMatches[actionMatches.length - 1][1].toLowerCase().replace(/-/g, '_') as ActionType;
    if (VALID_ACTIONS.has(candidate)) {
      action = candidate;
    }
  }

  const cleanText = rawText
    .replace(EMOTION_TAG_RE, '')
    .replace(ACTION_TAG_RE, '')
    .replace(/^\s+/, '')
    .trim();

  return {
    cleanText,
    emotion,
    action,
  };
}
