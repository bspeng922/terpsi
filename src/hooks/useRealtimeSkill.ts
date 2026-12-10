import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopBridge } from '../desktop';
import { buildPersonaSystemPrompt } from '../engine/chatter';
import { parseEmotionActionTags } from '../engine/emotionParser';
import { getAiLanguageDirective, getAppLocale, translateText } from '../i18n';
import { REALTIME_ACTION_TOOLS } from '../../desktop/ai-tools.mjs';
import { attachSpeechMediaStream } from '../audio/audioSpeechMeter';
import { claimMicrophone, type MicrophoneLease } from '../audio/microphone';

import type { PersonaId } from '../types/terpsi';

interface VoiceCall {
  id: string;
  peer: RTCPeerConnection;
  player: HTMLAudioElement;
  identityKey: string;
  handledCalls: Set<string>;
  events?: RTCDataChannel;
  microphone?: MicrophoneLease;
  cleanupMeter?: () => void;
  timeout?: number;
}

interface CustomMotionSummary {
  id: string;
  name: string;
  format: string;
  description?: string;
}

interface RealtimeSkillOptions {
  bridge: DesktopBridge;
  available: boolean;
  petName: string;
  persona: PersonaId;
  personaDescription: string;
  customMotions?: CustomMotionSummary[];
  onToolCall?: (toolName: string, args: Record<string, unknown>) => Promise<string> | string;
}

export function useRealtimeSkill({
  bridge,
  available,
  petName,
  persona,
  personaDescription,
  customMotions = [],
  onToolCall,
}: RealtimeSkillOptions) {
  const current = useRef<VoiceCall | null>(null);
  const [phase, setPhase] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [error, setError] = useState('');
  const [caption, setCaption] = useState('');
  const identity = useRef({ petName, persona, personaDescription, customMotions });
  identity.current = { petName, persona, personaDescription, customMotions };
  const toolCallRef = useRef(onToolCall);
  toolCallRef.current = onToolCall;

  const release = useCallback((call: VoiceCall) => {
    if (current.current !== call) return;
    current.current = null;
    window.clearTimeout(call.timeout);
    bridge.stopRealtimeConnection(call.id);
    call.cleanupMeter?.();
    call.microphone?.release();
    call.peer.close();
    call.player.pause();
    call.player.srcObject = null;
  }, [bridge]);

  const stop = useCallback((message = '') => {
    if (current.current) release(current.current);
    setPhase('idle');
    setError(message);
    setCaption('');
  }, [release]);

  const syncIdentity = useCallback((call: VoiceCall) => {
    const { petName, persona, personaDescription, customMotions } = identity.current;
    const locale = getAppLocale();
    const motionKey = customMotions.map((m) => `${m.id}:${m.name}`).join(',');
    const nextKey = `${petName}\0${persona}\0${personaDescription}\0${locale}\0${motionKey}`;
    if (current.current !== call || call.identityKey === nextKey || call.events?.readyState !== 'open') return;
    const customHint = customMotions.length
      ? `\nSaved custom motions/routines: ${JSON.stringify(customMotions.slice(0, 30))}`
      : '';
    const actionHint = 'When the user asks you to perform a pose, gesture, or dance (e.g. "做个xx动作"), call trigger_dance_move for presets or perform_custom_motion for saved/custom motions.';
    try {
      call.events.send(JSON.stringify({
        type: 'session.update',
        session: {
          type: 'realtime',
          instructions: `${buildPersonaSystemPrompt(persona, petName, personaDescription)}${getAiLanguageDirective(locale)}\nSpeak briefly and naturally.\n${actionHint}${customHint}`,
          tools: REALTIME_ACTION_TOOLS,
          tool_choice: 'auto',
        },
      }));
      call.identityKey = nextKey;
    } catch {
      stop(translateText('Unable to update persona during the live call. Please start a new call.'));
    }
  }, [stop]);

  useEffect(() => {
    if (current.current) syncIdentity(current.current);
  }, [petName, persona, personaDescription, customMotions, syncIdentity]);

  useEffect(() => {
    if (!available && current.current) stop();
  }, [available, stop]);

  useEffect(() => () => {
    if (current.current) release(current.current);
  }, [release]);

  const start = useCallback(async () => {
    if (!available || current.current) return;
    setError('');
    setCaption('');
    let call: VoiceCall | undefined;
    try {
      const peer = new RTCPeerConnection();
      const player = new Audio();
      player.autoplay = true;
      const session: VoiceCall = {
        id: crypto.randomUUID(),
        peer,
        player,
        identityKey: `${petName}\0${persona}\0${personaDescription}`,
        handledCalls: new Set(),
      };
      call = session;
      current.current = session;
      setPhase('connecting');

      session.microphone = claimMicrophone('realtime', stop);
      const microphone = await session.microphone.open({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      if (!microphone || current.current !== session) return;
      for (const track of microphone.getAudioTracks()) {
        peer.addTrack(track, microphone);
        track.addEventListener('ended', () => {
          if (current.current === session) stop(translateText('Microphone disconnected.'));
        }, { once: true });
      }
      peer.ontrack = ({ track, streams }) => {
        if (current.current !== session || track.kind !== 'audio') return;
        const remoteStream = streams[0] ?? new MediaStream([track]);
        player.srcObject = remoteStream;
        session.cleanupMeter?.();
        session.cleanupMeter = attachSpeechMediaStream(remoteStream);
        void player.play().catch(() => {
          if (current.current === session) stop(translateText('Unable to play live voice audio. Please check your output device and try again.'));
        });
      };
      const disconnect = () => {
        if (current.current === session) stop(translateText('Live voice connection closed. Please start again.'));
      };
      peer.onconnectionstatechange = () => {
        if (current.current !== session) return;
        if (peer.connectionState === 'connected') {
          window.clearTimeout(session.timeout);
          setPhase('live');
        } else if (peer.connectionState === 'failed' || peer.connectionState === 'closed') {
          disconnect();
        } else if (peer.connectionState === 'disconnected') {
          window.clearTimeout(session.timeout);
          session.timeout = window.setTimeout(disconnect, 5000);
        }
      };

      const events = peer.createDataChannel('oai-events');
      session.events = events;
      events.onopen = () => syncIdentity(session);
      events.onmessage = ({ data }) => {
        if (current.current !== session || typeof data !== 'string' || data.length > 32_768) return;
        try {
          const event = JSON.parse(data);
          if (['response.output_audio_transcript.done', 'response.audio_transcript.done'].includes(event?.type)
            && typeof event.transcript === 'string') {
            setCaption(parseEmotionActionTags(event.transcript).cleanText.slice(0, 1200));
          }
          if (event?.type === 'response.output_item.done' && event.item?.type === 'function_call'
            && typeof event.item.call_id === 'string' && typeof event.item.name === 'string'
            && !session.handledCalls.has(event.item.call_id)) {
            session.handledCalls.add(event.item.call_id);
            const callId = event.item.call_id;
            const toolName = event.item.name;
            let parsedArgs: Record<string, unknown> = {};
            try {
              if (typeof event.item.arguments === 'string' && event.item.arguments.trim()) {
                const obj = JSON.parse(event.item.arguments);
                if (obj && typeof obj === 'object' && !Array.isArray(obj)) parsedArgs = obj;
              }
            } catch { /* ignore malformed args */ }
            void Promise.resolve(toolCallRef.current?.(toolName, parsedArgs) ?? '')
              .catch((err) => (err instanceof Error ? err.message : translateText('Motion action did not complete.')))
              .then((output) => {
                if (current.current !== session || events.readyState !== 'open') return;
                events.send(JSON.stringify({
                  type: 'conversation.item.create',
                  item: { type: 'function_call_output', call_id: callId, output: String(output || 'Done') },
                }));
                events.send(JSON.stringify({ type: 'response.create' }));
              });
          }
          if (event?.type === 'error') {
            const message = event.error?.message;
            stop(typeof message === 'string' ? message.slice(0, 240) : translateText('The provider returned a live voice error.'));
          }
        } catch {
          // Only process JSON events from the voice provider.
        }
      };
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (current.current !== session) return;
      session.timeout = window.setTimeout(disconnect, 30_000);
      const sdp = await bridge.connectRealtime({
        id: session.id,
        sdp: offer.sdp ?? '',
        petName,
        persona,
        personaDescription,
        locale: getAppLocale(),
        customMotions: identity.current.customMotions,
      });
      if (current.current === session) await peer.setRemoteDescription({ type: 'answer', sdp });
    } catch (cause) {
      if (call && current.current !== call) return;
      const message = cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? translateText('Could not access microphone. Please check system permissions.')
        : cause instanceof Error ? cause.message : translateText('Live voice connection failed.');
      stop(message);
    }
  }, [available, bridge, petName, persona, personaDescription, stop, syncIdentity]);

  return { phase, error, caption, start, stop };
}
