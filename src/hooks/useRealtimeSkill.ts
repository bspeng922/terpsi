import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopBridge } from '../desktop';
import { buildPersonaSystemPrompt } from '../engine/chatter';
import { getAiLanguageDirective, getAppLocale, translateText } from '../i18n';
import type { PersonaId } from '../types/terpsi';
import { attachSpeechMediaStream } from '../audio/audioSpeechMeter';
import { claimMicrophone, type MicrophoneLease } from '../audio/microphone';

interface VoiceCall {
  id: string;
  peer: RTCPeerConnection;
  player: HTMLAudioElement;
  identityKey: string;
  events?: RTCDataChannel;
  microphone?: MicrophoneLease;
  cleanupMeter?: () => void;
  timeout?: number;
}

interface RealtimeSkillOptions {
  bridge: DesktopBridge;
  available: boolean;
  petName: string;
  persona: PersonaId;
  personaDescription: string;
}

export function useRealtimeSkill({ bridge, available, petName, persona, personaDescription }: RealtimeSkillOptions) {
  const current = useRef<VoiceCall | null>(null);
  const [phase, setPhase] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [error, setError] = useState('');
  const [caption, setCaption] = useState('');
  const identity = useRef({ petName, persona, personaDescription });
  identity.current = { petName, persona, personaDescription };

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
    const { petName, persona, personaDescription } = identity.current;
    const locale = getAppLocale();
    const nextKey = `${petName}\0${persona}\0${personaDescription}\0${locale}`;
    if (current.current !== call || call.identityKey === nextKey || call.events?.readyState !== 'open') return;
    try {
      call.events.send(JSON.stringify({
        type: 'session.update',
        session: {
          type: 'realtime',
          instructions: `${buildPersonaSystemPrompt(persona, petName, personaDescription)}${getAiLanguageDirective(locale)}\nSpeak briefly and naturally.`,
        },
      }));
      call.identityKey = nextKey;
    } catch {
      stop(translateText('Unable to update persona during the live call. Please start a new call.'));
    }
  }, [stop]);

  useEffect(() => {
    if (current.current) syncIdentity(current.current);
  }, [petName, persona, personaDescription, syncIdentity]);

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
      const session: VoiceCall = { id: crypto.randomUUID(), peer, player, identityKey: `${petName}\0${persona}\0${personaDescription}` };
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
            && typeof event.transcript === 'string') setCaption(event.transcript.slice(0, 1200));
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
        id: session.id, sdp: offer.sdp ?? '', petName, persona, personaDescription, locale: getAppLocale(),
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
