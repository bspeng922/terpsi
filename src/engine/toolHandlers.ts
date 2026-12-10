import { translateText } from '../i18n';
import { ALL_ACTION_IDS } from '../scene/presetActions';
import { resolveBuiltInAvatarId } from '../types/terpsi';
import { readCompanionSettings, type CompanionSettingsPatch } from './companionSettings';
import {
  createReminderAt,
  formatRemainingTime,
  formatReminderClock,
  resolveReminderTarget,
} from './reminderScheduler';
import type {
  ActionType,
  AudioSourceMode,
  AvatarId,
  EmotionType,
  ReminderItem,
  TrackInfo,
} from '../types/terpsi';

export type BuiltinAvatarId = Exclude<AvatarId, 'custom'>;

/**
 * Everything a built-in tool may touch. Keeping the runtime explicit (instead
 * of closing over React handlers) makes it trivial to add a new tool: implement
 * the handler, declare it in mcpManager, and extend this interface if needed.
 */
export interface BuiltinToolRuntime {
  now: number;
  reminders: ReminderItem[];
  addReminder: (item: ReminderItem) => void;
  removeReminder: (id: string) => void;
  updateCompanionSettings: (patch: CompanionSettingsPatch) => void;
  music: {
    mode: AudioSourceMode;
    pause: () => void;
    play: () => void;
    selectTrack: (trackId: string) => TrackInfo;
    getTrack: () => TrackInfo;
  };
  switchAvatar: (id: BuiltinAvatarId) => void;
  triggerAction: (action: ActionType, emotion: EmotionType, seconds: number) => void;
  performCustomMotion?: (request: { motionId?: string; description?: string }) => Promise<string> | string;
}

export type BuiltinToolHandler = (args: Record<string, unknown>, runtime: BuiltinToolRuntime) => string | Promise<string>;

const DANCE_MOVES: readonly ActionType[] = ALL_ACTION_IDS;

function activeReminders(runtime: BuiltinToolRuntime): ReminderItem[] {
  return runtime.reminders.filter((reminder) => !reminder.dismissed && !reminder.triggered);
}

/**
 * Registry of the locally executed MCP tools. The AI adapter only knows the
 * JSON schema; the execution side lives here so a new capability does not need
 * another branch in the app shell.
 */
export const BUILTIN_TOOL_HANDLERS: Record<string, BuiltinToolHandler> = {
  update_companion_settings(args, runtime) {
    const { patch, summary } = readCompanionSettings(args);
    runtime.updateCompanionSettings(patch);
    return translateText('Settings saved: {summary}.', { summary });
  },

  create_reminder(args, runtime) {
    const fallbackTitle = translateText('Desktop Reminder');
    const title = String(args.title || fallbackTitle).trim().slice(0, 120) || fallbackTitle;
    const target = resolveReminderTarget(args, runtime.now);
    const item = createReminderAt(title, target.triggerAt, runtime.now);
    runtime.addReminder(item);
    runtime.triggerAction('cheer', 'happy', 2.2);
    return translateText('Reminder set: "{title}" ({clock}, in {remaining}).', {
      title: item.title,
      clock: formatReminderClock(item.triggerAt, runtime.now),
      remaining: formatRemainingTime(item.triggerAt, runtime.now),
    });
  },

  list_reminders(_args, runtime) {
    const active = activeReminders(runtime);
    if (active.length === 0) return translateText('There are no pending desktop reminders right now.');
    const items = active
      .map((reminder) => `"${reminder.title}" (${formatRemainingTime(reminder.triggerAt, runtime.now)})`)
      .join(', ');
    return translateText('Pending reminders: {items}', { items });
  },

  delete_reminder(args, runtime) {
    const keyword = String(args.title_keyword || '').trim();
    const match = keyword && activeReminders(runtime).find((reminder) => reminder.title.includes(keyword));
    if (!match) return translateText('No pending reminder found matching "{keyword}".', { keyword });
    runtime.removeReminder(match.id);
    return translateText('Canceled reminder matching "{keyword}".', { keyword });
  },

  control_music(args, runtime) {
    const action = String(args.action || 'play');
    if (action === 'pause') {
      runtime.music.pause();
      if (runtime.music.mode === 'system') return translateText('System audio listening turned off.');
      if (runtime.music.mode === 'mic') return translateText('Live microphone listening turned off.');
      return translateText('Music paused.');
    }
    if (action === 'switch_track' && typeof args.track_id === 'string') {
      const track = runtime.music.selectTrack(args.track_id);
      return translateText('Switched to "{title}" ({bpm} BPM). Let us move to the beat!', { title: track.title, bpm: track.bpm });
    }
    runtime.music.play();
    const track = runtime.music.getTrack();
    return translateText('Now playing "{title}"—freestyle dance ready!', { title: track.title });
  },

  switch_avatar(args, runtime) {
    const id = resolveBuiltInAvatarId(args.avatar_id || 'lacrimosa');
    if (!id) return translateText('Kept the current avatar.');
    runtime.switchAvatar(id);
    return translateText('Switched to the {id} avatar!', { id: id.toUpperCase() });
  },

  trigger_dance_move(args, runtime) {
    const move = String(args.move || 'cheer') as ActionType;
    if (!DANCE_MOVES.includes(move)) return translateText('That dance move is not choreographed yet; keeping the current pose.');
    runtime.triggerAction(move, 'excited', 2.6);
    return translateText('Got it! Performing the move right now.');
  },

  perform_custom_motion(args, runtime) {
    const motionId = String(args.motion_id || '').trim();
    const description = String(args.custom_description || '').trim();
    if (!motionId && !description) {
      return translateText('Please tell me which motion or pose you would like me to perform.');
    }
    if (!runtime.performCustomMotion) {
      return translateText('Custom motion playback is currently unavailable.');
    }
    return runtime.performCustomMotion({
      ...(motionId ? { motionId } : {}),
      ...(description ? { description } : {}),
    });
  },
};

export function executeBuiltinTool(
  toolName: string,
  args: Record<string, unknown>,
  runtime: BuiltinToolRuntime,
): string | Promise<string> {
  const handler = BUILTIN_TOOL_HANDLERS[toolName];
  if (!handler) return translateText('Tool "{name}" is unavailable.', { name: toolName });
  const formatError = (error: unknown) => translateText('Tool "{name}" failed: {error}', {
    name: toolName,
    error: error instanceof Error ? error.message : translateText('Unknown error'),
  });
  try {
    const result = handler(args, runtime);
    if (typeof result === 'string') return result;
    return result.catch(formatError);
  } catch (error) {
    return formatError(error);
  }
}
