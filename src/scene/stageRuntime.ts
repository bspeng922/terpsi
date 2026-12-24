/**
 * StageRuntime — Imperative Three.js WebGL stage engine, avatar lifecycle, hit-testing,
 * pointer/drag/click gesture controller, concert stage manager, and adaptive render loop.
 *
 * CALLING SPEC:
 *   mountStageRuntime(options: StageRuntimeOptions) -> {
 *     handle: TerpsiStageHandle,
 *     swapAvatar(id: BuiltInAvatarId): void,
 *     applyBackdrop(id: BackdropId): void,
 *     updateRendering(): void,
 *     dispose(): void,
 *   }
 *   Side effects: Mounts WebGL canvas into container, binds pointer/window/IPC listeners, allocates GPU resources.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { isSpeechMeterActive, onSpeechVisemeActivity } from '../audio/audioSpeechMeter';
import type { TerpsiMusicEngine } from '../audio/musicEngine';
import type { DesktopPresencePhase } from '../components/DesktopPresence';
import { stepDanceStateMachine, triggerGesture } from '../engine/danceStateMachine';
import { translateText } from '../i18n';
import type { MotionBone } from '../types/motions';
import type {
  ActionType,
  AudioAnalysisFrame,
  AvatarId,
  BackdropId,
  BuiltInAvatarId,
  DanceState,
  EmotionType,
} from '../types/terpsi';
import { createAtmosphereEffects } from './atmosphereEffects';
import { createAvatarHitboxes, type PetInteraction } from './avatarHitboxes';
import type { HumanoidRig } from './avatarTypes';
import { getBackdrop } from './backdrops';
import { BUILT_IN_AVATARS } from './builtInAvatars';
import { playChoreography, type CompiledChoreography } from './choreography';
import { createConcertResolution } from './concertResolution';
import { createConcertStage, createSilentConcertBeat } from './concertStage';
import { createAnimatorContext, updateAvatarAnimation } from './danceAnimator';
import { publishEmbeddedClips } from './embeddedClipStore';
import {
  loadExternalAvatarSource,
  type AvatarMotionSupport,
  type ExternalAvatarSource,
  type PreparedAvatar,
} from './externalAvatar';
import { createStageEffects } from './stageEffects';
import { createStageInteraction } from './stageInteraction';

export interface TerpsiStageHandle {
  triggerAction: (action: ActionType, emotion?: EmotionType, durationSec?: number) => void;
  loadCustomModel: (source: ExternalAvatarSource, beforeMount?: () => Promise<void>) => Promise<AvatarMotionSupport>;
  rotateCustomModel: (quarterTurns: number, saveOrientation: () => Promise<void>) => Promise<AvatarMotionSupport>;
  playDance: (motion: CompiledChoreography, syncMusic?: boolean) => boolean;
  stopDance: () => void;
}

export interface StagePropsSnapshot {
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
  listeningToVoice: boolean;
  showVisualizer: boolean;
  onTelemetry: (audio: AudioAnalysisFrame, dance: DanceState) => void;
  onPetInteract: (type: PetInteraction) => void;
  onScaleWheel: (deltaScale: number) => void;
}

export interface StageRuntimeOptions {
  container: HTMLDivElement;
  propsRef: { current: StagePropsSnapshot };
  danceStateRef: { current: DanceState };
  loadedAvatarIdRef: { current: AvatarId };
  onWebglFallback: (fallback: boolean) => void;
  onModelError: (error: string | null) => void;
}

const SHADOW_RADIUS = 0.52;
const IDLE_SETTLE_MS = 650;
const IDLE_ATMOSPHERE_FRAME_DELAY_MS = 34;
const TELEMETRY_INTERVAL_MS = 110;
const CURSOR_UPDATE_INTERVAL_MS = 30;

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(5, 8, 15, 0.62)');
    grad.addColorStop(0.55, 'rgba(5, 8, 15, 0.25)');
    grad.addColorStop(1, 'rgba(5, 8, 15, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
}

export function mountStageRuntime({
  container,
  propsRef,
  danceStateRef,
  loadedAvatarIdRef,
  onWebglFallback,
  onModelError,
}: StageRuntimeOptions) {
  const isSoftwareGl = detectSoftwareWebGL();
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'default',
      alpha: true,
      stencil: false,
    });
  } catch {
    onWebglFallback(true);
    propsRef.current.onAvatarReady();
    const unsub = window.terpsi.onCursor((point) => {
      const element = point && !point.overPanel ? document.elementFromPoint(point.x, point.y) : null;
      window.terpsi.setInteractive(Boolean(element?.closest('[data-pet-interactive]')));
    });
    return {
      handle: null as TerpsiStageHandle | null,
      swapAvatar: () => {},
      applyBackdrop: () => {},
      updateRendering: () => {},
      dispose: unsub,
    };
  }

  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;
  renderer.setDrawingBufferSize(width, height, isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x000000, 0);

  container.appendChild(renderer.domElement);
  const gl = renderer.getContext() as WebGL2RenderingContext;

  const scene = new THREE.Scene();
  const initialBackdrop = getBackdrop(propsRef.current.backdropId);
  const initialTheme = initialBackdrop.theme;

  const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
  camera.position.set(0, 1.02, 3.85);
  camera.lookAt(0, 0.88, 0);

  let environment: THREE.WebGLRenderTarget | undefined;
  function ensureEnvironment() {
    if (environment) return;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    try {
      environment = pmrem.fromScene(room, 0.04, 0.1, 100, { size: 128 });
      scene.environment = environment.texture;
    } finally {
      room.dispose();
      pmrem.dispose();
    }
  }
  function releaseEnvironmentIfUnused() {
    if (environment && !rigNeedsEnvironment && !concertActive) {
      scene.environment = null;
      environment.dispose();
      environment = undefined;
    }
  }

  const hemiLight = new THREE.HemisphereLight(initialTheme.sky, 0x2c241d, 0.85);
  const keyLight = new THREE.DirectionalLight(initialTheme.key, 1.85);
  keyLight.position.set(2.8, 4.4, 3.2);
  const rimLight = new THREE.DirectionalLight(initialTheme.rim, 1.15);
  rimLight.position.set(-2.6, 2.8, -2.6);
  const stageBeatLight = new THREE.PointLight(initialTheme.accent, 0.4, 7.5, 1.6);
  stageBeatLight.position.set(0, 0.65, 1.1);
  scene.add(hemiLight, keyLight, rimLight, stageBeatLight);

  const petCarrier = new THREE.Group();
  scene.add(petCarrier);

  const shadowTex = createContactShadowTexture();
  const contactShadowGeo = new THREE.CircleGeometry(0.52, 24);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  petCarrier.add(contactShadow);

  const effects = createStageEffects(petCarrier, initialTheme);
  const atmosphere = createAtmosphereEffects(petCarrier);
  atmosphere.setAtmosphere(initialBackdrop.atmosphere);
  const hitboxes = createAvatarHitboxes(petCarrier);

  const avatarHolder = new THREE.Group();
  petCarrier.add(avatarHolder);
  const initialAvatar = propsRef.current.avatarId;
  let currentRig: HumanoidRig | PreparedAvatar | null = null;
  let rigNeedsEnvironment = false;
  const animCtx = createAnimatorContext();

  let lift = 0;
  let avatarPop = 1;
  let contextLost = false;
  let recoveryTimer = 0;
  let disposed = false;

  const fitRig = (rig: HumanoidRig) => {
    interaction.markHitboxesDirty();
    contactShadow.scale.setScalar(rig.metrics.shadowRadius / SHADOW_RADIUS);
    avatarPop = 0.9;
    avatarHolder.scale.setScalar(avatarPop);
    rigNeedsEnvironment = false;
    rig.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (rigNeedsEnvironment || !mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      rigNeedsEnvironment = materials.some((material) => (material as THREE.MeshStandardMaterial).isMeshStandardMaterial);
    });
    if (!rigNeedsEnvironment) releaseEnvironmentIfUnused();
  };

  let modelLoadSeq = 0;

  const mountRig = (rig: HumanoidRig | PreparedAvatar, id: AvatarId | 'fallback') => {
    if (currentRig) {
      avatarHolder.remove(currentRig.root);
      currentRig.dispose();
    }
    rig.id = id;
    currentRig = rig;
    avatarHolder.add(currentRig.root);
    container.dataset.renderedAvatar = id;
    propsRef.current.onMotionBones(rig.motionRig?.bones ?? []);
    publishEmbeddedClips(
      rig.embeddedMotion?.clips ?? [],
      (index) => {
        if (currentRig !== rig || propsRef.current.presence === 'exit') return;
        stopPreview();
        if (rig.embeddedMotion?.play(index)) {
          danceStateRef.current = triggerGesture(danceStateRef.current, 'none', 'excited', 2);
          invalidate();
        }
      },
      () => {
        if (currentRig !== rig) return;
        rig.embeddedMotion?.stop();
        invalidate();
      },
    );
    fitRig(currentRig);
    invalidate();
  };

  const loadModel = async (source: ExternalAvatarSource, id: AvatarId, beforeMount?: () => Promise<void>) => {
    const seq = ++modelLoadSeq;
    onModelError(null);
    let nextRig: Awaited<ReturnType<typeof loadExternalAvatarSource>>;
    try {
      nextRig = await loadExternalAvatarSource(source, id === 'custom');
    } catch (error) {
      if (!disposed && seq === modelLoadSeq && id !== 'custom') {
        if (!currentRig) {
          const { buildProceduralAvatar } = await import('./avatarBuilder');
          if (!disposed && seq === modelLoadSeq) mountRig(buildProceduralAvatar('lyra'), 'fallback');
        }
        if (!disposed && seq === modelLoadSeq) onModelError(translateText('Failed to load "{name}". Kept the current avatar.', { name: source.name }));
      }
      throw error;
    }
    if (disposed || seq !== modelLoadSeq) {
      nextRig.dispose();
      return;
    }
    if (beforeMount) {
      try {
        await beforeMount();
        if (disposed || seq !== modelLoadSeq) throw new Error(translateText('Model loading was canceled.'));
      } catch (error) {
        nextRig.dispose();
        throw error;
      }
    }
    mountRig(nextRig, id);
    loadedAvatarIdRef.current = id;
    return nextRig.motionSupport;
  };

  const swapAvatar = (id: BuiltInAvatarId) => {
    const avatar = BUILT_IN_AVATARS[id];
    void loadModel({ ...avatar, releaseUploadedImages: true }, id).catch((error) => {
      console.error(`${avatar.name} 模型加载失败`, error);
    });
  };

  const applyBackdrop = (id: BackdropId) => {
    const backdrop = getBackdrop(id);
    const { theme } = backdrop;
    hemiLight.color.setHex(theme.sky);
    keyLight.color.setHex(theme.key);
    rimLight.color.setHex(theme.rim);
    effects.setTheme(theme);
    stageBeatLight.color.setHex(theme.accent);
    atmosphere.setAtmosphere(backdrop.atmosphere);
    invalidate();
  };

  const domEl = renderer.domElement;
  const bridge = window.terpsi;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const concertBackground = new THREE.Color(0x090c18);
  const concertResolution = createConcertResolution();
  let concert: ReturnType<typeof createConcertStage> | undefined;
  let silentBeat: ReturnType<typeof createSilentConcertBeat> | undefined;
  let concertActive = false;
  let lastPresence: StagePropsSnapshot['presence'] = null;
  let renderedAvatar = false;
  let walkDirection: number | null = null;

  const interaction = createStageInteraction({
    domEl,
    bridge,
    camera,
    hitboxes,
    getCurrentRig: () => currentRig,
    isContextLost: () => contextLost,
    getProps: () => propsRef.current,
    danceStateRef,
    invalidate,
  });

  const unsubscribeWalk = bridge.onWalkDirection((direction) => {
    walkDirection = direction;
    invalidate();
  });

  let contextVersion = 0;
  const onContextLost = (e: Event) => {
    window.clearTimeout(recoveryTimer);
    contextVersion++;
    e.preventDefault();
    contextLost = true;
    updateRendering();
    onWebglFallback(true);
  };
  const onContextRestored = async () => {
    const version = contextVersion;
    const rig = currentRig;
    // Keep drawing paused until all of this context's textures can be uploaded.
    if (rig && 'restoreTextures' in rig && rig.restoreTextures) {
      try {
        await rig.restoreTextures();
      } catch (error) {
        if (disposed || version !== contextVersion) return;
        if (currentRig === rig) {
          console.error('Failed to restore avatar textures', error);
          recoveryTimer = window.setTimeout(onContextRestored, 1500);
          return;
        }
      }
    }
    if (disposed || version !== contextVersion) return;
    contextLost = false;
    environment?.dispose();
    environment = undefined;
    scene.environment = null;
    shadowTex.needsUpdate = true;
    concert?.restoreContext();
    onWebglFallback(false);
    updateRendering();
  };

  domEl.addEventListener('webglcontextlost', onContextLost);
  domEl.addEventListener('webglcontextrestored', onContextRestored);

  let bufferWidth = width;
  let bufferHeight = height;
  let desktopRatio = renderer.getPixelRatio();
  let bufferRatio = desktopRatio;
  const resize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    camera.aspect = w / h;
    const nextDesktopRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    if (w !== bufferWidth || h !== bufferHeight || nextDesktopRatio !== desktopRatio) concertResolution.reset();
    desktopRatio = nextDesktopRatio;
    const pixelBudget = isSoftwareGl ? 960 * 540 : 1920 * 1080;
    const ratio = concertActive ? Math.min(desktopRatio, Math.sqrt(pixelBudget / (w * h))) * concertResolution.scale : desktopRatio;
    if (w !== bufferWidth || h !== bufferHeight || ratio !== bufferRatio) {
      renderer.setDrawingBufferSize(w, h, ratio);
      bufferWidth = w;
      bufferHeight = h;
      bufferRatio = ratio;
    }
    const concertDistance = Math.max(5.35, 6.85 / camera.aspect);
    camera.position.set(0, concertActive ? 1.39 : 1.02, concertActive ? concertDistance : 3.85);
    camera.lookAt(0, concertActive ? 0.61 : 0.88, 0);
    if (concertActive) concert?.resize(h * ratio, camera);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    interaction.refreshRect();
  };
  const onResize = () => {
    resize();
    invalidate();
  };
  const resizeObserver = new ResizeObserver(onResize);
  resizeObserver.observe(container);
  window.addEventListener('resize', onResize);

  let frameId = 0;
  let drawTimer = 0;
  let lastTime = 0;
  let settleUntil = 0;
  let lastTelemetryPush = -Infinity;
  let reportedPlaying: boolean | undefined;
  let reportedDance: DanceState | undefined;
  let pendingFence: WebGLSync | null = null;
  let previewDance: ReturnType<typeof playChoreography> | null = null;
  let liveDance: ReturnType<typeof playChoreography> | null = null;
  let concertChoice: CompiledChoreography | null = null;
  const mutedAudioFrame: AudioAnalysisFrame = {
    isPlaying: false, bass: 0, mid: 0, high: 0, rms: 0, bpm: 60, isBeat: false, beatPhase: 0, energyLevel: 'low', bins: [],
  };

  function canRender() {
    return !disposed && !contextLost && !document.hidden && !propsRef.current.ecoMode;
  }
  function requestFrame() {
    if (canRender() && !frameId && !drawTimer) frameId = window.requestAnimationFrame(tick);
  }
  function scheduleFrame(delay: number) {
    if (!canRender() || drawTimer) return;
    drawTimer = window.setTimeout(() => {
      drawTimer = 0;
      requestFrame();
    }, delay);
  }
  function invalidate() {
    settleUntil = performance.now() + IDLE_SETTLE_MS;
    requestFrame();
  }
  function clearFence() {
    if (!pendingFence) return;
    gl.deleteSync(pendingFence);
    pendingFence = null;
  }
  function cancelFrame() {
    window.cancelAnimationFrame(frameId);
    window.clearTimeout(drawTimer);
    frameId = drawTimer = lastTime = 0;
    clearFence();
  }
  function stopPreview() {
    if (!previewDance) return;
    previewDance = null;
    propsRef.current.onDancePreview(false);
  }

  let subscribedEngine = propsRef.current.musicEngine;
  let unsubscribeActivity = subscribedEngine.onActivity(invalidate);
  const unsubscribeViseme = onSpeechVisemeActivity(invalidate);

  function updateRendering() {
    if (propsRef.current.musicEngine !== subscribedEngine) {
      unsubscribeActivity();
      subscribedEngine = propsRef.current.musicEngine;
      unsubscribeActivity = subscribedEngine.onActivity(invalidate);
    }
    if (canRender()) {
      invalidate();
    } else {
      if (propsRef.current.ecoMode) stopPreview();
      cancelFrame();
      interaction.cancelPress();
      interaction.updateCursor();
    }
  }

  function paceSoftwareRenderer() {
    pendingFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (pendingFence) gl.flush();
    const poll = () => {
      if (pendingFence && gl.getSyncParameter(pendingFence, gl.SYNC_STATUS) === gl.UNSIGNALED) {
        drawTimer = window.setTimeout(poll, 5);
        return;
      }
      clearFence();
      scheduleFrame(80);
    };
    drawTimer = window.setTimeout(poll, 5);
  }

  function tick(now: number) {
    frameId = 0;
    if (!canRender()) return;
    const dt = lastTime ? Math.min(0.25, Math.max(0.001, (now - lastTime) / 1000)) : 1 / 60;
    lastTime = now;

    try {
      if (concertActive !== propsRef.current.concertMode) {
        concertActive = propsRef.current.concertMode;
        concertResolution.reset();
        if (concertActive) {
          interaction.resetForConcert(true);
          stopPreview();
          concert ??= createConcertStage(scene, renderer);
          silentBeat = createSilentConcertBeat();
          danceStateRef.current = triggerGesture(danceStateRef.current, 'none', 'neutral', 0);
        } else {
          silentBeat = undefined;
          stopPreview();
          interaction.resetForConcert(false);
          releaseEnvironmentIfUnused();
        }
        concert?.setVisible(concertActive);
        keyLight.intensity = concertActive ? 2.15 : 1.85;
        scene.background = concertActive ? concertBackground : null;
        resize();
        interaction.updateCursor();
      }
      if (concertActive && !isSoftwareGl && concertResolution.sample(now)) resize();
      const currentPresence = propsRef.current.presence;
      if (currentPresence !== lastPresence) {
        lastPresence = currentPresence;
        if (currentPresence === 'exit') {
          interaction.cancelPress();
          stopPreview();
        }
        if (!reducedMotion.matches) {
          if (currentPresence === 'enter') {
            danceStateRef.current = triggerGesture(danceStateRef.current, 'welcome_open', 'excited', 1.2);
          } else if (currentPresence === 'exit') {
            danceStateRef.current = triggerGesture(danceStateRef.current, 'farewell_wave', 'happy', 1.5);
          }
        }
      }
      const nextChoice = concertActive ? propsRef.current.concertDance : null;
      if (concertChoice !== nextChoice) {
        concertChoice = nextChoice;
        liveDance = concertChoice ? playChoreography(concertChoice) : null;
        if (concertActive) silentBeat = createSilentConcertBeat(concertChoice?.bpm);
      }
      const { musicEngine: activeEngine, listeningToVoice } = propsRef.current;
      const audioFrame = activeEngine.sampleFrame(dt);
      let performanceFrame: AudioAnalysisFrame;
      if (listeningToVoice && !concertActive) {
        mutedAudioFrame.bpm = audioFrame.bpm;
        mutedAudioFrame.beatPhase = audioFrame.beatPhase;
        mutedAudioFrame.energyLevel = audioFrame.energyLevel;
        mutedAudioFrame.bins = audioFrame.bins;
        performanceFrame = mutedAudioFrame;
      } else {
        performanceFrame = audioFrame.isPlaying ? audioFrame : silentBeat?.(dt) ?? audioFrame;
      }
      if (concertActive && !audioFrame.isPlaying && performanceFrame.isBeat) activeEngine.playConcertBeat();
      const dragMoved = interaction.isDragging();
      const pointerNdc = interaction.getPointerNdc();
      let choreography = null;
      if (!dragMoved && !listeningToVoice && !currentPresence) {
        if (previewDance) {
          choreography = previewDance(audioFrame, dt);
          if (!choreography) stopPreview();
        }
        choreography ??= liveDance?.(performanceFrame, dt) ?? null;
      }
      const dance = stepDanceStateMachine(danceStateRef.current, performanceFrame, dt);
      danceStateRef.current = dance;
      const reduceMotion = reducedMotion.matches;
      if (concertActive) concert?.update(performanceFrame, now, reduceMotion);
      const speakingLipSync = isSpeechMeterActive();
      const embeddedActive = Boolean(currentRig?.embeddedMotion?.isPlaying());
      const animating = concertActive || audioFrame.isPlaying || speakingLipSync || dance.stage !== 'idle'
        || dance.actionRemaining > 0 || dance.emotionRemaining > 0 || dragMoved || walkDirection !== null
        || choreography !== null || embeddedActive;
      const animateAtmosphere = atmosphere.visible && !reduceMotion;
      atmosphere.update(dt, concertActive, animateAtmosphere);

      lift = THREE.MathUtils.damp(lift, dragMoved ? 0.18 : 0, 12, dt);
      avatarHolder.position.y = lift;
      contactShadowMat.opacity = 0.55 - lift;
      if (avatarPop < 0.999) {
        avatarPop = THREE.MathUtils.damp(avatarPop, 1, 11, dt);
        avatarHolder.scale.setScalar(avatarPop);
      } else if (avatarPop < 1) {
        avatarPop = 1;
        avatarHolder.scale.setScalar(1);
      }

      if (currentRig) {
        updateAvatarAnimation(
          currentRig,
          dance,
          performanceFrame,
          animCtx,
          pointerNdc.x,
          pointerNdc.y,
          dragMoved,
          dt,
          performanceFrame.isPlaying || concertActive || choreography ? null : walkDirection,
          choreography,
        );
        interaction.markHitboxesDirty();
      }

      const previewBeat = choreography?.beat ?? (dance.activeAction === 'dance_combo' ? animCtx.actionBeat : null);
      const showEffects = propsRef.current.showVisualizer;
      if (rigNeedsEnvironment || concertActive || (showEffects && (performanceFrame.isPlaying || previewBeat !== null))) ensureEnvironment();
      effects.update(performanceFrame, now, showEffects, dance.stage === 'chorus', previewBeat);

      stageBeatLight.intensity = THREE.MathUtils.damp(
        stageBeatLight.intensity,
        performanceFrame.isPlaying ? 0.7 + performanceFrame.bass * 1.8 : 0.3,
        12,
        dt,
      );

      renderer.render(scene, camera);
      if (!renderedAvatar && currentRig) {
        renderedAvatar = true;
        propsRef.current.onAvatarReady();
      }
      if (interaction.hasCursor() && now - interaction.getLastCursorUpdate() >= CURSOR_UPDATE_INTERVAL_MS) {
        interaction.updateCursor();
      }

      if (reportedPlaying !== audioFrame.isPlaying || reportedDance?.stage !== dance.stage || reportedDance.activeAction !== dance.activeAction
        || now - lastTelemetryPush >= TELEMETRY_INTERVAL_MS) {
        lastTelemetryPush = now;
        reportedPlaying = audioFrame.isPlaying;
        reportedDance = dance;
        propsRef.current.onTelemetry(audioFrame, dance);
      }
      if (animating) settleUntil = now + IDLE_SETTLE_MS;
      const needsFastFrame = animating || Boolean(currentRig && (now < settleUntil || animCtx.isBlinking));
      if (needsFastFrame || animateAtmosphere) {
        if (isSoftwareGl) paceSoftwareRenderer();
        else if (needsFastFrame) requestFrame();
        else scheduleFrame(IDLE_ATMOSPHERE_FRAME_DELAY_MS);
      }
    } catch (error) {
      console.error('3D stage tick error:', error);
      // Recover render loop cleanly after transient frame failure instead of halting forever
      scheduleFrame(120);
    }
    if (!frameId && !drawTimer) lastTime = 0;
  }

  const handle: TerpsiStageHandle = {
    triggerAction: (action, emotion, durationSec) => {
      if (propsRef.current.presence === 'exit') return;
      currentRig?.embeddedMotion?.stop();
      danceStateRef.current = triggerGesture(danceStateRef.current, action, emotion, durationSec);
      invalidate();
    },
    playDance: (motion, syncMusic = true) => {
      if (!currentRig || propsRef.current.presence === 'exit') return false;
      currentRig.embeddedMotion?.stop();
      previewDance = playChoreography(motion, syncMusic);
      propsRef.current.onDancePreview(true);
      danceStateRef.current = triggerGesture(danceStateRef.current, 'none', 'excited', 2);
      invalidate();
      return true;
    },
    stopDance: () => {
      currentRig?.embeddedMotion?.stop();
      stopPreview();
      invalidate();
    },
    loadCustomModel: async (source, beforeMount) => {
      const support = await loadModel(source, 'custom', beforeMount);
      if (!support) throw new Error(translateText('Model loading was canceled.'));
      return support;
    },
    rotateCustomModel: async (quarterTurns, saveOrientation) => {
      const rig = currentRig;
      if (loadedAvatarIdRef.current !== 'custom' || !rig || !('setQuarterTurns' in rig)) {
        throw new Error(translateText('Custom model is not loaded yet.'));
      }
      await saveOrientation();
      if (disposed || currentRig !== rig) throw new Error(translateText('Avatar has already changed.'));
      rig.setQuarterTurns(quarterTurns);
      interaction.markHitboxesDirty();
      propsRef.current.onMotionBones(rig.motionRig?.bones ?? []);
      invalidate();
      return rig.motionSupport;
    },
  };

  document.addEventListener('visibilitychange', updateRendering);
  reducedMotion.addEventListener('change', updateRendering);
  if (initialAvatar !== 'custom') swapAvatar(initialAvatar);
  updateRendering();

  return {
    handle,
    swapAvatar,
    applyBackdrop,
    updateRendering,
    dispose() {
      disposed = true;
      window.clearTimeout(recoveryTimer);
      cancelFrame();
      document.removeEventListener('visibilitychange', updateRendering);
      reducedMotion.removeEventListener('change', updateRendering);
      domEl.removeEventListener('webglcontextlost', onContextLost);
      domEl.removeEventListener('webglcontextrestored', onContextRestored);
      resizeObserver.disconnect();
      window.removeEventListener('resize', onResize);
      interaction.dispose();
      unsubscribeWalk();
      unsubscribeActivity();
      unsubscribeViseme();
      publishEmbeddedClips([]);
      currentRig?.dispose();
      shadowTex.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();
      effects.dispose();
      atmosphere.dispose();
      concert?.dispose();
      hitboxes.dispose();
      environment?.dispose();
      renderer.dispose();
      if (domEl.parentNode === container) container.removeChild(domEl);
    },
  };
}
