/**
 * useSkillBridge — Connects the companion skill host (useSkillHost) to stage animations,
 * music playback, avatar switching, reminders, and reactive state-change events.
 *
 * CALLING SPEC:
 *   const { dispatchSkillEvent, runSkill, skillErrors } = useSkillBridge(options);
 *   Side effects: Dispatches chatter/music/concert/awake events to registered companion skills.
 */
import { useEffect, useRef } from 'react';
import type { ChatterLibrary } from '../desktop';
import { createReminder } from '../engine/reminderScheduler';
import type { MotionLibrary } from '../types/motions';
import type { ActionType, AvatarId, BuiltInAvatarId, EmotionType, McpServerConfig, ReminderItem } from '../types/terpsi';
import { useSkillHost } from './useSkillHost';

export interface UseSkillBridgeOptions {
  bridge: Window['terpsi'];
  servers: McpServerConfig[];
  chatter: ChatterLibrary | null;
  dances: MotionLibrary | null;
  petName: string;
  avatarId: AvatarId;
  ecoMode: boolean;
  concertMode: boolean;
  quietCompanion: boolean;
  inVoiceCall: boolean;
  audioIsPlaying: boolean;
  remindersEnabled: boolean;
  autoSpeakReplies: boolean;
  hasSpeechModel: boolean;
  bubbleIsReminder: boolean;
  isBusy: () => boolean;
  playDance: (id: string, syncMusic?: boolean, stillAllowed?: () => boolean) => Promise<boolean>;
  updateReminders: (updater: (current: ReminderItem[]) => ReminderItem[]) => void;
  triggerStage: (action: ActionType, emotion: EmotionType, seconds: number) => void;
  showBubble: (text: string, source?: 'chat' | 'chatter' | 'notice' | 'reminder' | 'error') => void;
  speakReply: (text: string) => Promise<void>;
  selectAvatar: (id: BuiltInAvatarId) => void;
  playMusic: () => void;
  pauseMusic: () => void;
}

export function useSkillBridge({
  bridge,
  servers,
  chatter,
  dances,
  petName,
  avatarId,
  ecoMode,
  concertMode,
  quietCompanion,
  inVoiceCall,
  audioIsPlaying,
  remindersEnabled,
  autoSpeakReplies,
  hasSpeechModel,
  bubbleIsReminder,
  isBusy,
  playDance,
  updateReminders,
  triggerStage,
  showBubble,
  speakReply,
  selectAvatar,
  playMusic,
  pauseMusic,
}: UseSkillBridgeOptions) {
  const skillGuardRef = useRef({ ecoMode, quietCompanion, isBusy });
  skillGuardRef.current = { ecoMode, quietCompanion, isBusy };

  const { dispatch: dispatchSkillEvent, run: runSkill, errors: skillErrors } = useSkillHost({
    bridge,
    servers,
    chatter,
    dances,
    playDance: (id, stillAwake) => {
      const allowed = () => stillAwake() && !skillGuardRef.current.ecoMode && !skillGuardRef.current.quietCompanion && !skillGuardRef.current.isBusy();
      return allowed() ? playDance(id, true, allowed) : Promise.resolve(false);
    },
    state: { name: petName, avatarId, awake: !ecoMode, concert: concertMode, musicPlaying: audioIsPlaying, voiceActive: inVoiceCall },
    applyCommands: (commands, trigger) => {
      const canPresent = !ecoMode && !inVoiceCall && !isBusy() && !bubbleIsReminder
        && (trigger.type === 'manual' || !quietCompanion);
      let count = 0;
      for (const command of commands) {
        if (command.type === 'reminder') {
          if (!remindersEnabled) continue;
          const item = createReminder(command.title, command.delaySeconds);
          updateReminders((current) => [item, ...current]);
        } else if (!canPresent) {
          continue;
        } else if (command.type === 'motion') {
          triggerStage(command.action, command.emotion, command.seconds);
        } else if (command.type === 'bubble' && !concertMode) {
          showBubble(command.text, 'notice');
        } else if (command.type === 'speech' && !concertMode && autoSpeakReplies && hasSpeechModel) {
          void speakReply(command.text);
        } else if (command.type === 'appearance') {
          selectAvatar(command.avatarId);
        } else if (command.type === 'music') {
          if (command.action === 'play') playMusic();
          else pauseMusic();
        } else {
          continue;
        }
        count++;
      }
      return count;
    },
  });

  const previousChatterVersion = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!chatter) return;
    const previous = previousChatterVersion.current;
    previousChatterVersion.current = chatter.version;
    if (previous !== undefined && previous !== chatter.version) {
      dispatchSkillEvent({ type: 'chatter.updated', version: chatter.version });
    }
  }, [chatter, dispatchSkillEvent]);

  const previousSkillState = useRef({ playing: audioIsPlaying, concertMode, ecoMode });
  useEffect(() => {
    const previous = previousSkillState.current;
    previousSkillState.current = { playing: audioIsPlaying, concertMode, ecoMode };
    if (previous.playing !== audioIsPlaying) dispatchSkillEvent({ type: 'music-changed', playing: audioIsPlaying });
    if (previous.concertMode !== concertMode) dispatchSkillEvent({ type: 'concert-changed', active: concertMode });
    if (previous.ecoMode !== ecoMode) dispatchSkillEvent({ type: 'awake-changed', awake: !ecoMode });
  }, [audioIsPlaying, concertMode, dispatchSkillEvent, ecoMode]);

  return { dispatchSkillEvent, runSkill, skillErrors } as const;
}
