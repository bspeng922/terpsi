/**
 * TerpsiStage — Slim React wrapper around the imperative WebGL StageRuntime.
 * Mounts the WebGLRenderer once and forwards reactive props via stable refs.
 *
 * CALLING SPEC:
 *   <TerpsiStage petName musicEngine avatarId backdropId ecoMode concertMode ... />
 *   Side effects: Mounts and disposes StageRuntime on mount/unmount.
 */
import { useEffect, useRef, useState } from 'react';
import type { TerpsiMusicEngine } from '../audio/musicEngine';
import { DesktopPresence, type DesktopPresencePhase } from '../components/DesktopPresence';
import { translateText } from '../i18n';
import type { MotionBone } from '../types/motions';
import type {
  AudioAnalysisFrame,
  AvatarId,
  BackdropId,
  BuiltInAvatarId,
  DanceState,
} from '../types/terpsi';
import type { PetInteraction } from './avatarHitboxes';
import type { CompiledChoreography } from './choreography';
import { mountStageRuntime, type StagePropsSnapshot, type TerpsiStageHandle } from './stageRuntime';

export type { TerpsiStageHandle } from './stageRuntime';

interface TerpsiStageProps {
  petName: string;
  musicEngine: TerpsiMusicEngine;
  avatarId: AvatarId;
  backdropId: BackdropId;
  ecoMode: boolean;
  concertMode: boolean;
  concertDance: CompiledChoreography | null;
  onMotionBones: (bones: MotionBone[]) => void;
  onDancePreview: (active: boolean) => void;
  presence: DesktopPresencePhase | 'loading' | null;
  onAvatarReady: () => void;
  onPresenceFinished: (phase: DesktopPresencePhase) => void;
  listeningToVoice: boolean;
  showVisualizer: boolean;
  initialDanceState: DanceState;
  onTelemetry: (audio: AudioAnalysisFrame, dance: DanceState) => void;
  onPetInteract: (type: PetInteraction) => void;
  onScaleWheel: (deltaScale: number) => void;
  stageRef: React.MutableRefObject<TerpsiStageHandle | null>;
  className?: string;
  style?: React.CSSProperties;
}

export function TerpsiStage({
  petName,
  musicEngine,
  avatarId,
  backdropId,
  ecoMode,
  concertMode,
  concertDance,
  onMotionBones,
  onDancePreview,
  presence,
  onAvatarReady,
  onPresenceFinished,
  listeningToVoice,
  showVisualizer,
  initialDanceState,
  onTelemetry,
  onPetInteract,
  onScaleWheel,
  stageRef,
  className = 'desktop-stage',
  style,
}: TerpsiStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);

  const propsRef = useRef<StagePropsSnapshot>({
    musicEngine,
    avatarId,
    backdropId,
    ecoMode,
    concertMode,
    concertDance,
    onMotionBones,
    onDancePreview,
    presence,
    onAvatarReady,
    listeningToVoice,
    showVisualizer,
    onTelemetry,
    onPetInteract,
    onScaleWheel,
  });
  propsRef.current = {
    musicEngine,
    avatarId,
    backdropId,
    ecoMode,
    concertMode,
    concertDance,
    onMotionBones,
    onDancePreview,
    presence,
    onAvatarReady,
    listeningToVoice,
    showVisualizer,
    onTelemetry,
    onPetInteract,
    onScaleWheel,
  };

  const danceStateRef = useRef<DanceState>(initialDanceState);
  const loadedAvatarIdRef = useRef<AvatarId>(avatarId);
  const loadedBackdropIdRef = useRef<BackdropId>(backdropId);
  const internalApiRef = useRef<{
    swapAvatar: (id: BuiltInAvatarId) => void;
    applyBackdrop: (id: BackdropId) => void;
    updateRendering: () => void;
  } | null>(null);

  useEffect(() => {
    if (avatarId !== 'custom' && avatarId !== loadedAvatarIdRef.current) {
      loadedAvatarIdRef.current = avatarId;
      internalApiRef.current?.swapAvatar(avatarId);
    }
  }, [avatarId]);

  useEffect(() => {
    if (backdropId !== loadedBackdropIdRef.current) {
      loadedBackdropIdRef.current = backdropId;
      internalApiRef.current?.applyBackdrop(backdropId);
    }
  }, [backdropId]);

  useEffect(() => {
    internalApiRef.current?.updateRendering();
  }, [ecoMode, concertMode, concertDance, presence, listeningToVoice, showVisualizer, musicEngine]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const runtime = mountStageRuntime({
      container,
      propsRef,
      danceStateRef,
      loadedAvatarIdRef,
      onWebglFallback: setWebglFallback,
      onModelError: setModelError,
    });
    internalApiRef.current = {
      swapAvatar: runtime.swapAvatar,
      applyBackdrop: runtime.applyBackdrop,
      updateRendering: runtime.updateRendering,
    };
    stageRef.current = runtime.handle;
    return () => {
      internalApiRef.current = null;
      stageRef.current = null;
      runtime.dispose();
    };
  }, [stageRef]);

  return (
    <div className={className} style={style} data-presence={presence ?? undefined}>
      <div
        ref={mountRef}
        data-testid="terpsi-canvas-stage"
        role="img"
        aria-label={concertMode
          ? translateText("{name}'s fullscreen concert", { name: petName })
          : translateText("{name}'s 3D avatar", { name: petName })}
        className="desktop-canvas"
      />
      {(presence === 'enter' || presence === 'exit') && (
        <DesktopPresence key={presence} phase={presence} petName={petName} onFinish={onPresenceFinished} />
      )}
      {modelError && !webglFallback && (
        <div className="desktop-webgl-notice" role="status" data-pet-interactive>
          {modelError}
        </div>
      )}
      {webglFallback && (
        <div className="desktop-webgl-notice" data-pet-interactive>
          <p>{translateText('3D rendering is temporarily unavailable')}</p>
          {!concertMode && (
            <button type="button" className="desktop-secondary" onClick={() => window.terpsi.showMenu()}>
              {translateText('Companion Menu')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
