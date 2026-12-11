import { useCallback, useEffect, useRef, useState } from 'react';
import { STUDIO_TRACKS, TerpsiMusicEngine } from '../audio/musicEngine';
import type { DesktopBridge, SystemAudioStatus } from '../desktop';
import { translateText } from '../i18n';
import type { AudioSourceMode, TrackInfo } from '../types/terpsi';

interface MusicControllerOptions {
  bridge: DesktopBridge;
  ecoMode: boolean;
  concertDrums: boolean;
  initialSystemAudio: boolean;
  onNotice: (text: string, isError?: boolean) => void;
  onWake: () => void;
  onSystemAudioPreferenceChange: (preferSystemAudio: boolean) => void;
}

/**
 * Owns the Web Audio engine and every playback-source transition (built-in
 * synth, local file, microphone, system loopback). Keeping this out of the app
 * shell means the UI only has to render the returned snapshot.
 */
export function useMusicController({
  bridge,
  ecoMode,
  concertDrums,
  initialSystemAudio,
  onNotice,
  onWake,
  onSystemAudioPreferenceChange,
}: MusicControllerOptions) {
  const [engine] = useState(() => new TerpsiMusicEngine(bridge.supportsSystemAudio && initialSystemAudio));
  const [currentTrack, setCurrentTrack] = useState<TrackInfo>(() => engine.getTrack());
  const [audioMode, setAudioMode] = useState<AudioSourceMode>(() => engine.getMode());
  const [systemAudioStatus, setSystemAudioStatus] = useState<SystemAudioStatus>('idle');
  const [volume, setVolumeState] = useState(0.65);
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;

  const syncAudioSource = useCallback(() => {
    const mode = engine.getMode();
    setAudioMode(mode);
    setCurrentTrack(engine.getTrack());
    if (bridge.supportsSystemAudio) onSystemAudioPreferenceChange(mode === 'system');
  }, [bridge.supportsSystemAudio, engine, onSystemAudioPreferenceChange]);

  useEffect(() => {
    return () => engine.dispose();
  }, [engine]);

  useEffect(() => engine.onActivity(() => {
    setAudioMode(engine.getMode());
    setCurrentTrack(engine.getTrack());
  }), [engine]);

  useEffect(() => {
    if (!bridge.supportsSystemAudio) return;
    if (initialSystemAudio && engine.getMode() !== 'system' && !engine.getIsPlaying()) {
      engine.startSystemListen();
      setAudioMode(engine.getMode());
      setCurrentTrack(engine.getTrack());
    } else if (!initialSystemAudio && engine.getMode() === 'system') {
      engine.pause();
      setAudioMode(engine.getMode());
      setCurrentTrack(engine.getTrack());
    }
  }, [bridge.supportsSystemAudio, engine, initialSystemAudio]);

  useEffect(() => {
    if (!ecoMode) return;
    engine.sleep();
    syncAudioSource();
  }, [ecoMode, engine, syncAudioSource]);

  const listenToSystem = audioMode === 'system' && !ecoMode && !concertDrums;
  useEffect(() => {
    if (!listenToSystem) {
      setSystemAudioStatus('idle');
      return;
    }
    setSystemAudioStatus('starting');
    const unsubscribeFrame = bridge.onSystemAudioFrame((frame) => engine.pushSystemSpectrum(frame));
    const unsubscribeStatus = bridge.onSystemAudioStatus((status) => {
      engine.resetSystemSpectrum();
      setSystemAudioStatus(status);
    });
    bridge.setSystemAudioEnabled(true);
    return () => {
      unsubscribeFrame();
      unsubscribeStatus();
      bridge.setSystemAudioEnabled(false);
      engine.resetSystemSpectrum();
    };
  }, [bridge, engine, listenToSystem]);

  const toggleSystem = useCallback(() => {
    if (!bridge.supportsSystemAudio) return;
    if (engine.getMode() === 'system') {
      engine.pause();
    } else {
      engine.startSystemListen();
      onWake();
    }
    syncAudioSource();
  }, [bridge.supportsSystemAudio, engine, onWake, syncAudioSource]);

  const selectTrack = useCallback((trackId: string): TrackInfo => {
    onWake();
    const track = engine.selectTrack(trackId, true);
    syncAudioSource();
    noticeRef.current(translateText('Switched to "{title}" ({bpm} BPM). Let us move to the beat!', { title: track.title, bpm: track.bpm }));
    return track;
  }, [engine, onWake, syncAudioSource]);

  const togglePlayback = useCallback(() => {
    if (engine.getMode() === 'system') return;
    onWake();
    const playing = engine.togglePlay();
    syncAudioSource();
    if (playing) {
      const track = engine.getTrack();
      noticeRef.current(translateText('Music on! "{title}" freestyle dance is ready.', { title: track.title }));
    } else {
      noticeRef.current(translateText('Music paused. Taking a graceful little break.'));
    }
  }, [engine, onWake, syncAudioSource]);

  const setVolume = useCallback((value: number) => {
    setVolumeState(value);
    engine.setVolume(value);
  }, [engine]);

  const uploadAudio = useCallback(async (file: File) => {
    try {
      onWake();
      const track = await engine.loadAudioFile(file);
      syncAudioSource();
      if (track) noticeRef.current(translateText('Loaded local track "{title}". Live spectrum analysis is active!', { title: track.title }));
    } catch {
      syncAudioSource();
      noticeRef.current(translateText('Unable to play this audio file. Please try standard MP3, WAV, or OGG format.'), true);
    }
  }, [engine, onWake, syncAudioSource]);

  const toggleMicrophone = useCallback(async () => {
    if (engine.getMode() === 'mic') {
      engine.pause();
      syncAudioSource();
      noticeRef.current(translateText('Live microphone listening turned off.'));
      return;
    }
    try {
      onWake();
      if (!await engine.startMicrophoneListen()) return;
      syncAudioSource();
      noticeRef.current(translateText('Live mic listening is on! Play music nearby and I will dance right on beat.'));
    } catch (error) {
      let message = error instanceof Error ? error.message : translateText('Could not open microphone.');
      if (error instanceof DOMException) {
        switch (error.name) {
          case 'NotAllowedError':
            message = translateText('Please allow Terpsi to use your microphone in system privacy settings.');
            break;
          case 'NotFoundError':
            message = translateText('No microphone was found. Check your system sound input settings.');
            break;
          case 'NotReadableError':
          case 'AbortError':
            message = translateText('Could not start the microphone. Check your selected sound input and try again.');
            break;
        }
      }
      noticeRef.current(message, true);
    }
  }, [engine, onWake, syncAudioSource]);

  const useSynth = useCallback(() => {
    onWake();
    if (engine.getMode() !== 'synth') {
      const fallback = STUDIO_TRACKS.find((track) => track.id === engine.getTrack().id) ?? STUDIO_TRACKS[0];
      engine.selectTrack(fallback.id, true);
    } else {
      engine.play();
    }
    syncAudioSource();
  }, [engine, onWake, syncAudioSource]);

  const pause = useCallback(() => {
    engine.pause();
    syncAudioSource();
  }, [engine, syncAudioSource]);

  const play = useCallback(() => {
    if (engine.getMode() === 'mic') engine.pause();
    engine.play();
    syncAudioSource();
  }, [engine, syncAudioSource]);

  return {
    engine,
    currentTrack,
    audioMode,
    systemAudioStatus,
    volume,
    toggleSystem,
    selectTrack,
    togglePlayback,
    setVolume,
    uploadAudio,
    toggleMicrophone,
    useSynth,
    pause,
    play,
    syncAudioSource,
  } as const;
}
