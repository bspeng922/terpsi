/**
 * DesktopChatBar — Liquid-glass chat input rendered beneath the pet on demand.
 *
 * CALLING SPEC:
 *   <DesktopChatBar
 *     petName={string}
 *     isSending={boolean}
 *     toolPending={boolean}
 *     hasStt={boolean}
 *     inputRef={RefObject<HTMLInputElement | null>}
 *     onSendMessage={(text) => void}
 *     onClose={() => void}
 *   />
 */
import { useState, type FormEvent } from 'react';
import { Mic, Send, Square } from 'lucide-react';
import type { useSpeechRecording } from '../hooks/useSpeechRecording';
import { useI18n } from '../i18n';
import { GlassRefraction } from './GlassRefraction';

interface DesktopChatBarProps {
  petName: string;
  isSending: boolean;
  toolPending: boolean;
  hasStt: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSendMessage: (text: string) => void;
  speech: ReturnType<typeof useSpeechRecording>;
  onClose: () => void;
}

export function DesktopChatBar({
  petName,
  isSending,
  toolPending,
  hasStt,
  inputRef,
  onSendMessage,
  speech,
  onClose,
}: DesktopChatBarProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const recording = speech.phase === 'recording';
  const opening = speech.phase === 'opening';
  const transcribing = speech.phase === 'transcribing';
  const blocked = isSending || toolPending || speech.phase !== 'idle';

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || blocked) return;
    setDraft('');
    onSendMessage(trimmed);
  };

  const placeholder = transcribing
    ? t('Transcribing speech…')
    : recording
      ? t('Listening, click to stop…')
      : opening ? t('Starting microphone…') : isSending
        ? t('{name} is thinking…', { name: petName })
        : toolPending
          ? t('Confirm the action in the bubble above first')
          : t('Say something to {name}…', { name: petName });

  return (
    <form
      onSubmit={handleSubmit}
      data-pet-interactive
      className="desktop-chat-pill"
    >
      <GlassRefraction />
      <label htmlFor="desktop-pet-chat-input" className="sr-only">
        {t('Chat with {name}', { name: petName })}
      </label>
      <input
        id="desktop-pet-chat-input"
        ref={inputRef}
        type="text"
        maxLength={1500}
        disabled={blocked}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.currentTarget.blur();
            onClose();
          }
        }}
        placeholder={placeholder}
        className="desktop-chat-input"
      />
      {hasStt && (
        <button
          type="button"
          onClick={() => {
            if (recording) speech.stop();
            else if (opening) speech.cancel();
            else void speech.start();
          }}
          disabled={isSending || toolPending || transcribing}
          aria-label={recording ? t('Stop voice input') : opening ? t('Cancel microphone') : t('Voice input')}
          title={recording ? t('Click to stop and send') : opening ? t('Cancel microphone') : t('Voice input')}
          className={`desktop-chat-btn ${recording ? 'is-recording' : ''}`}
        >
          {recording || opening ? <Square size={11} aria-hidden="true" /> : <Mic size={12} aria-hidden="true" />}
        </button>
      )}
      <button
        type="submit"
        disabled={blocked || !draft.trim()}
        aria-label={t('Send message')}
        title={t('Send (Enter)')}
        className="desktop-chat-send"
      >
        <Send size={12} aria-hidden="true" />
      </button>
    </form>
  );
}
