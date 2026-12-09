/**
 * DesktopStageOverlay — Renders the pet window's floating overlays: concert header bar,
 * edge-aware speech bubble anchor, inline desktop chat bar, live voice chip, and file drop scrim.
 *
 * CALLING SPEC:
 *   <DesktopStageOverlay ... />
 *   Side effects: None (pure presentation delegating actions via callbacks).
 */
import type { ReactNode, RefObject } from 'react';
import { BUBBLE_BAND } from '../../desktop/pet-layout.mjs';
import type { DesktopEdgeState } from '../desktop';
import type { useSpeechRecording } from '../hooks/useSpeechRecording';
import { useI18n } from '../i18n';
import { DesktopChatBar } from './DesktopChatBar';

interface DesktopStageOverlayProps {
  petName: string;
  concertMode: boolean;
  concertDrums: boolean;
  canUseConcertDrums: boolean;
  isPlayingMusic: boolean;
  exitConcertRef: RefObject<HTMLButtonElement | null>;
  onToggleConcertDrums: () => void;
  onExitConcert: () => void;
  showPetBubble: boolean;
  bubbleSource: string;
  bubbleElement: ReactNode;
  bubbleAtTop: boolean;
  overhang: DesktopEdgeState['overhang'];
  hasChat: boolean;
  chatBottomOffset: number;
  stageBottomOffset: number;
  isSendingChat: boolean;
  hasPendingTool: boolean;
  hasStt: boolean;
  desktopChatInputRef: RefObject<HTMLInputElement | null>;
  speech: ReturnType<typeof useSpeechRecording>;
  onSendMessage: (text: string) => void;
  onCloseChat: () => void;
  inVoiceCall: boolean;
  voicePhase: 'idle' | 'connecting' | 'live';
  exiting: boolean;
  onStopVoice: () => void;
  isDragOverFile: boolean;
}

export function DesktopStageOverlay({
  petName,
  concertMode,
  concertDrums,
  canUseConcertDrums,
  isPlayingMusic,
  exitConcertRef,
  onToggleConcertDrums,
  onExitConcert,
  showPetBubble,
  bubbleSource,
  bubbleElement,
  bubbleAtTop,
  overhang,
  hasChat,
  chatBottomOffset,
  stageBottomOffset,
  isSendingChat,
  hasPendingTool,
  hasStt,
  desktopChatInputRef,
  speech,
  onSendMessage,
  onCloseChat,
  inVoiceCall,
  voicePhase,
  exiting,
  onStopVoice,
  isDragOverFile,
}: DesktopStageOverlayProps) {
  const { t } = useI18n();
  return (
    <>
      {concertMode && (
        <header className="concert-header">
          <div>
            <h1>{t("{name}'s Live Stage", { name: petName })}</h1>
            <p>{concertDrums ? t('Drum Beat') : isPlayingMusic ? t('Music Sync') : t('Silent Stage')}</p>
          </div>
          <div className="concert-controls">
            {canUseConcertDrums && (
              <button
                type="button"
                className="concert-control"
                aria-pressed={concertDrums}
                onClick={onToggleConcertDrums}
              >
                {t('Drums')}
              </button>
            )}
            <button
              ref={exitConcertRef}
              type="button"
              className="concert-control"
              aria-keyshortcuts="Escape"
              onClick={onExitConcert}
            >
              {t('Exit Fullscreen')} <kbd>Esc</kbd>
            </button>
          </div>
        </header>
      )}

      {showPetBubble && (!concertMode || bubbleSource === 'reminder') && (
        <div
          className={concertMode ? 'desktop-bubble concert-reminder' : `desktop-bubble ${bubbleAtTop ? 'is-top' : 'is-bottom'}`}
          style={concertMode ? undefined : {
            ...(bubbleAtTop
              ? { top: `${4 + overhang.top}px`, height: `${Math.max(48, BUBBLE_BAND - 8 - overhang.top)}px` }
              : { bottom: `${6 + overhang.bottom}px`, height: `${Math.max(48, BUBBLE_BAND - 10 - overhang.bottom)}px` }),
            left: `${8 + overhang.left}px`,
            right: `${8 + overhang.right}px`,
          }}
        >
          {bubbleElement}
        </div>
      )}

      {hasChat && (
        <div
          className="desktop-chat-anchor"
          hidden={concertMode}
          style={{
            bottom: `${chatBottomOffset}px`,
            left: `${8 + overhang.left}px`,
            right: `${8 + overhang.right}px`,
          }}
        >
          <DesktopChatBar
            petName={petName}
            isSending={isSendingChat}
            toolPending={hasPendingTool}
            hasStt={hasStt}
            inputRef={desktopChatInputRef}
            onSendMessage={onSendMessage}
            speech={speech}
            onClose={onCloseChat}
          />
        </div>
      )}

      {inVoiceCall && !concertMode && !exiting && (
        <button
          type="button"
          className="voice-call-chip"
          data-pet-interactive
          style={{ bottom: `${stageBottomOffset + 6}px` }}
          onClick={onStopVoice}
        >
          {voicePhase === 'connecting' ? t('Cancel Voice Call') : t('End Call')}
        </button>
      )}

      {isDragOverFile && !exiting && <div className="desktop-drop">{t('Drop to import 3D model or audio')}</div>}
    </>
  );
}
