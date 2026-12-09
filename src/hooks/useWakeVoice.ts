import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DesktopBridge, WakeWord } from '../desktop';
import { claimMicrophone, getMicrophoneOwner, subscribeMicrophone, type MicrophoneLease } from '../audio/microphone';
import { translateText } from '../i18n';
import workletUrl from '../audio/wakePcm.worklet.js?url&no-inline';

interface WakeVoiceOptions {
  bridge: DesktopBridge;
  enabled: boolean;
  ready: boolean;
  paused: boolean;
  word: WakeWord;
  onWake: () => void;
}

export function useWakeVoice({ bridge, enabled, ready, paused, word, onWake }: WakeVoiceOptions) {
  const owner = useSyncExternalStore(subscribeMicrophone, getMicrophoneOwner);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [cycle, advance] = useState(0);
  const callback = useRef(onWake);
  callback.current = onWake;
  const canListen = enabled && ready && !paused && (owner === null || owner === 'wake');

  useEffect(() => {
    setError('');
    if (!canListen) return;
    let closed = false;
    let context: AudioContext | undefined;
    let node: AudioWorkletNode | undefined;
    let lease: MicrophoneLease | undefined;
    const id = crypto.randomUUID();
    function close() {
      if (closed) return;
      closed = true;
      setListening(false);
      bridge.stopWakeDetector(id);
      if (node) {
        node.port.close();
        node.disconnect();
      }
      if (context) void context.close().catch(() => {});
      lease?.release();
    }
    const unsubscribe = bridge.onWakeDetection((message) => {
      if (closed || message.id !== id) return;
      if ('error' in message) {
        close();
        setError(message.error);
      } else {
        // The next mode preempts the wake lease; no wake PCM is forwarded.
        callback.current();
        close();
        advance((value) => value + 1);
      }
    });
    void (async () => {
      try {
        lease = claimMicrophone('wake', close);
        const stream = await lease.open({ echoCancellation: true, noiseSuppression: true });
        if (!stream || closed) return;
        for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => {
          if (closed) return;
          close();
          setError(translateText('Microphone disconnected.'));
        }, { once: true });
        try {
          context = new AudioContext({ sampleRate: 16000 });
        } catch {
          context = new AudioContext();
        }
        await context.audioWorklet.addModule(workletUrl);
        if (closed) return;
        const started = await bridge.startWakeDetector({ id, word });
        if (closed) return;
        if (!started) {
          close();
          return;
        }
        node = new AudioWorkletNode(context, 'terpsi-wake-pcm', { channelCount: 1, channelCountMode: 'explicit' });
        const mute = context.createGain();
        mute.gain.value = 0;
        node.port.onmessage = ({ data }) => {
          if (!closed) bridge.sendWakeFrame(id, data);
        };
        context.createMediaStreamSource(stream).connect(node).connect(mute).connect(context.destination);
        await context.resume();
        if (!closed) setListening(true);
      } catch (error) {
        if (closed) return;
        close();
        setError(error instanceof DOMException && error.name === 'NotAllowedError'
          ? translateText('Please allow Terpsi to use your microphone in system privacy settings.')
          : error instanceof Error ? error.message : translateText('Local voice wake failed to start.'));
      }
    })();
    return () => {
      unsubscribe();
      close();
    };
  }, [bridge, canListen, cycle, word]);

  return { listening, error };
}
