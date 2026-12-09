import { useCallback, useEffect, useRef, useState } from 'react';
import { claimMicrophone, type MicrophoneLease } from '../audio/microphone';
import type { DesktopBridge } from '../desktop';
import { translateText } from '../i18n';

type RecordingPhase = 'idle' | 'opening' | 'recording' | 'transcribing';
interface Capture {
  id: string;
  lease?: MicrophoneLease;
  recorder?: MediaRecorder;
  context?: AudioContext;
  timer?: number;
}

function encode(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function release(capture: Capture) {
  window.clearInterval(capture.timer);
  if (capture.context) {
    void capture.context.close().catch(() => {});
    capture.context = undefined;
  }
  if (capture.recorder) {
    capture.recorder.onstop = null;
    capture.recorder.onerror = null;
    capture.recorder.ondataavailable = null;
    if (capture.recorder.state !== 'inactive') capture.recorder.stop();
    capture.recorder = undefined;
  }
  capture.lease?.release();
  capture.lease = undefined;
}

export function useSpeechRecording({
  bridge, available, onMessage, onNotice,
}: {
  bridge: DesktopBridge;
  available: boolean;
  onMessage: (text: string) => void;
  onNotice: (text: string, error?: boolean) => void;
}) {
  const current = useRef<Capture | null>(null);
  const latest = useRef({ onMessage, onNotice, available });
  latest.current = { onMessage, onNotice, available };
  const [phase, setPhase] = useState<RecordingPhase>('idle');
  const cancel = useCallback(() => {
    const capture = current.current;
    if (!capture) return;
    current.current = null;
    release(capture);
    bridge.cancelTranscription(capture.id);
    setPhase('idle');
  }, [bridge]);

  useEffect(() => {
    if (!available) cancel();
  }, [available, cancel]);
  useEffect(() => cancel, [cancel]);

  const stop = useCallback(() => {
    const recorder = current.current?.recorder;
    if (recorder?.state === 'recording') recorder.stop();
  }, []);

  const start = useCallback(async (automatic = false) => {
    if (!latest.current.available || current.current) return;
    const capture: Capture = { id: crypto.randomUUID() };
    current.current = capture;
    setPhase('opening');
    let speechSeen = !automatic;

    function fail(error: unknown) {
      if (current.current !== capture) return;
      cancel();
      latest.current.onNotice(error instanceof DOMException && error.name === 'NotAllowedError'
        ? translateText('Please allow Terpsi to use your microphone in system privacy settings.')
        : error instanceof Error ? error.message : translateText('Voice input failed.'), true);
    }

    try {
      capture.lease = claimMicrophone('voice', cancel);
      const stream = await capture.lease.open({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      if (!stream || current.current !== capture) return;
      for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => fail(new Error(translateText('Microphone disconnected.'))), { once: true });
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((mime) => MediaRecorder.isTypeSupported(mime));
      if (!mimeType) throw new Error(translateText('No supported audio recording format found on this system.'));
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      const chunks: Blob[] = [];
      capture.recorder = recorder;
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onerror = () => fail(new Error(translateText('Recording stopped unexpectedly.')));
      recorder.onstop = async () => {
        if (current.current !== capture) return;
        release(capture);
        if (!speechSeen) {
          cancel();
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType });
        if (blob.size < 256) {
          cancel();
          return;
        }
        setPhase('transcribing');
        try {
          const buffer = await blob.arrayBuffer();
          if (current.current !== capture || !latest.current.available) return;
          const { text } = await bridge.transcribeAudio({ id: capture.id, base64: encode(new Uint8Array(buffer)), mime: blob.type });
          if (current.current !== capture || !latest.current.available) return;
          if (text.trim()) latest.current.onMessage(text.trim());
          else latest.current.onNotice(translateText('No clear speech was detected.'), true);
        } catch (error) {
          fail(error);
        } finally {
          if (current.current === capture) cancel();
        }
      };
      let analyser: AnalyserNode | undefined;
      const samples = new Float32Array(512);
      if (automatic) {
        const context = new AudioContext();
        capture.context = context;
        analyser = context.createAnalyser();
        analyser.fftSize = samples.length;
        context.createMediaStreamSource(stream).connect(analyser);
        // The analyser is sampled locally. It has no route to the audio output.
        void context.resume().catch(fail);
      }
      recorder.start(250);
      setPhase('recording');
      const started = performance.now();
      let lastSpeech = started;
      let voicedFrames = 0;
      capture.timer = window.setInterval(() => {
        const now = performance.now();
        if (analyser) {
          analyser.getFloatTimeDomainData(samples);
          let power = 0;
          for (const sample of samples) power += sample * sample;
          const voiced = Math.sqrt(power / samples.length) >= (speechSeen ? 0.012 : 0.02);
          if (voiced) {
            if (++voicedFrames >= 2) speechSeen = true;
            lastSpeech = now;
          } else {
            voicedFrames = 0;
          }
          if (speechSeen && now - lastSpeech >= 1200 || !speechSeen && now - started >= 6000) stop();
        }
        if (now - started >= (automatic ? 18_000 : 45_000)) stop();
      }, 60);
    } catch (error) {
      fail(error);
    }
  }, [bridge, cancel, stop]);

  return { phase, start, stop, cancel };
}
