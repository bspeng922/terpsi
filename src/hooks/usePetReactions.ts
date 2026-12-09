/**
 * usePetReactions — Handles direct 3D avatar click/limb/pat/poke/drag interactions,
 * drag-drop file imports, and proactive idle/drop reactions.
 *
 * CALLING SPEC:
 *   const { handlePetInteract, handleDropFile } = usePetReactions(options);
 *   Side effects: Triggers 3D stage actions, chatter bubbles, proactive AI, and model/audio imports.
 */
import { useCallback, useRef } from 'react';
import type { ChatterCategory } from '../engine/chatter';
import { translateText } from '../i18n';
import type { PetInteraction } from '../scene/avatarHitboxes';
import { PRESET_ACTIONS } from '../scene/presetActions';
import type { TerpsiStageHandle } from '../scene/TerpsiStage';
import type { ActionType, EmotionType } from '../types/terpsi';

const PAT_ACTIONS = PRESET_ACTIONS.filter((item) => ['pat_head', 'nod', 'shy_cover'].includes(item.id));
const POKE_ACTIONS = PRESET_ACTIONS.filter((item) => ['poke', 'peek', 'cheer'].includes(item.id));
const LIMB_REACTIONS: Record<'arm' | 'leg', readonly { action: ActionType; emotion: EmotionType; text: string }[]> = {
  arm: [
    { action: 'wave', emotion: 'happy', text: 'You tapped my hand, here is a wave!' },
    { action: 'high_five', emotion: 'excited', text: 'High five!' },
  ],
  leg: [
    { action: 'jump', emotion: 'surprised', text: 'Whoa, you tapped my toes!' },
    { action: 'tiptoe_spin', emotion: 'happy', text: 'Watch me do a tiptoe spin!' },
  ],
};

function pickRandomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

const CLICK_BUBBLE_COOLDOWN_MS = 3500;

interface UsePetReactionsOptions {
  stageRef: React.MutableRefObject<TerpsiStageHandle | null>;
  dragRevision: React.MutableRefObject<number>;
  dragging: React.MutableRefObject<boolean>;
  canChangeBubble: () => boolean;
  chatterLine: (category: ChatterCategory) => string;
  dispatchSkillEvent: (event: { type: 'interaction'; interaction: PetInteraction }) => void;
  recordBehavior: (type: 'pat' | 'poke' | 'drag' | 'edge' | 'chat' | 'music' | 'avatar', detail?: string) => void;
  showBubble: (text: string | null, source?: 'chatter' | 'chat' | 'reminder' | 'notice' | 'error') => void;
  showNoticeBubble: (text: string, isError?: boolean) => void;
  triggerProactiveAi: (
    event: 'pat_head' | 'poke' | 'edge' | 'idle',
    fallbackText: string,
    fallbackAction: ActionType,
    fallbackEmotion: EmotionType,
  ) => Promise<void>;
  openAndFocusChat: () => void;
  toggleChatWithFocus: () => void;
  handleImportModel: (file: File) => Promise<void>;
  uploadAudio: (file: File) => Promise<void>;
  setIsDragOverFile: (active: boolean) => void;
}

export function usePetReactions({
  stageRef,
  dragRevision,
  dragging,
  canChangeBubble,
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
}: UsePetReactionsOptions) {
  const clickCounterRef = useRef(0);
  const lastClickBubbleAtRef = useRef(0);

  const allowClickBubble = useCallback(() => {
    const now = Date.now();
    if (!canChangeBubble() || now - lastClickBubbleAtRef.current < CLICK_BUBBLE_COOLDOWN_MS) {
      return false;
    }
    lastClickBubbleAtRef.current = now;
    return true;
  }, [canChangeBubble]);

  const handlePetInteract = useCallback(
    (type: PetInteraction) => {
      dispatchSkillEvent({ type: 'interaction', interaction: type });
      if (type === 'arm' || type === 'leg') {
        const reaction = pickRandomItem(LIMB_REACTIONS[type]);
        stageRef.current?.triggerAction(reaction.action, reaction.emotion, 2.2);
        if (allowClickBubble()) showBubble(translateText(reaction.text), 'chatter');
      } else if (type === 'head') {
        recordBehavior('pat');
        clickCounterRef.current += 1;
        const choice = pickRandomItem(PAT_ACTIONS);
        if (!allowClickBubble()) {
          stageRef.current?.triggerAction(choice.id, choice.emotion, 2.2);
        } else if (clickCounterRef.current % 4 === 0) {
          void triggerProactiveAi('pat_head', chatterLine('pat_head'), choice.id, choice.emotion);
        } else {
          stageRef.current?.triggerAction(choice.id, choice.emotion, 2.2);
          showBubble(chatterLine('pat_head'), 'chatter');
        }
      } else if (type === 'body') {
        recordBehavior('poke');
        clickCounterRef.current += 1;
        const choice = pickRandomItem(POKE_ACTIONS);
        if (!allowClickBubble()) {
          stageRef.current?.triggerAction(choice.id, choice.emotion, 2.2);
        } else if (clickCounterRef.current % 4 === 0) {
          void triggerProactiveAi('poke', chatterLine('poke'), choice.id, choice.emotion);
        } else {
          stageRef.current?.triggerAction(choice.id, choice.emotion, 2.2);
          showBubble(chatterLine('poke'), 'chatter');
        }
      } else if (type === 'drag_start') {
        dragRevision.current++;
        dragging.current = true;
        recordBehavior('drag');
      } else if (type === 'drag_end') {
        dragging.current = false;
      } else if (type === 'double_click') {
        openAndFocusChat();
      } else if (type === 'ctrl_click') {
        toggleChatWithFocus();
      }
    },
    [allowClickBubble, chatterLine, dispatchSkillEvent, dragRevision, dragging, openAndFocusChat, recordBehavior, showBubble, stageRef, toggleChatWithFocus, triggerProactiveAi],
  );

  const handleDropFile = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      setIsDragOverFile(false);
      const file = event.dataTransfer.files?.[0];
      if (!file) return;
      const lower = file.name.toLowerCase();
      if (/\.(vrm|glb|gltf)$/i.test(lower)) {
        void handleImportModel(file);
      } else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(lower)) {
        void uploadAudio(file);
      } else {
        showNoticeBubble(translateText('Drop a .vrm / .glb / .gltf 3D model, or an .mp3 / .wav audio file.'), true);
      }
    },
    [handleImportModel, setIsDragOverFile, showNoticeBubble, uploadAudio],
  );

  return { handlePetInteract, handleDropFile } as const;
}
