/**
 * AvatarPreview — Studio lineup renderer for all 4 built-in 3D GLB avatars.
 *
 * CALLING SPEC:
 *   Loaded by avatar-preview.html; sets window.terpsiPreview.ready = true after all models mount.
 *   Side effects: Renders WebGL canvas into #app.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createInitialDanceState } from '../engine/danceStateMachine';
import { BUILT_IN_AVATARS } from '../scene/builtInAvatars';
import { createAnimatorContext, updateAvatarAnimation } from '../scene/danceAnimator';
import { loadExternalAvatarSource, type PreparedAvatar } from '../scene/externalAvatar';
import { BUILT_IN_AVATAR_IDS, type AudioAnalysisFrame, type BuiltInAvatarId } from '../types/terpsi';

const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, window.innerWidth / window.innerHeight, 0.05, 30);
camera.position.set(0, 0.96, 4.75);
camera.lookAt(0, 0.84, 0);

const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
const env = pmrem.fromScene(room, 0.04);
scene.environment = env.texture;

scene.add(new THREE.HemisphereLight(0xedf2ff, 0x2a231c, 0.9));
const key = new THREE.DirectionalLight(0xfff1dc, 1.9);
key.position.set(2.8, 4.4, 3.6);
const rim = new THREE.DirectionalLight(0xa6ccff, 1.2);
rim.position.set(-2.6, 2.8, -2.6);
const fill = new THREE.DirectionalLight(0xffe5c2, 0.65);
fill.position.set(-3.4, 1.8, 2.2);
scene.add(key, rim, fill);

// Soft studio floor disc
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(3.4, 64),
  new THREE.MeshStandardMaterial({ color: 0x1b2130, roughness: 0.88, metalness: 0.05 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const avatars = new Map<BuiltInAvatarId, { slot: THREE.Group; rig: PreparedAvatar; ctx: ReturnType<typeof createAnimatorContext>; x: number }>();
const baseState = { ...createInitialDanceState(), activeEmotion: 'happy' as const, emotionRemaining: 999 };
const audio: AudioAnalysisFrame = {
  isPlaying: false,
  bass: 0,
  mid: 0,
  high: 0,
  rms: 0,
  bpm: 118,
  isBeat: false,
  beatPhase: 0,
  energyLevel: 'low',
  bins: [],
};

let mode: 'lineup' | 'face' = 'lineup';
let faceTarget: BuiltInAvatarId = 'nanally';

function applyMode() {
  document.body.classList.toggle('face-mode', mode === 'face');
  if (mode === 'face') {
    for (const [id, entry] of avatars) {
      entry.slot.visible = id === faceTarget;
      entry.slot.position.x = 0;
    }
    camera.position.set(0, 1.38, 1.15);
    camera.lookAt(0, 1.32, 0);
    camera.fov = 24;
  } else {
    for (const entry of avatars.values()) {
      entry.slot.visible = true;
      entry.slot.position.x = entry.x;
    }
    camera.position.set(0, 0.96, 4.95);
    camera.lookAt(0, 0.84, 0);
    camera.fov = 28;
  }
  camera.updateProjectionMatrix();
}

declare global {
  interface Window {
    terpsiPreview: {
      focus: (mode: 'lineup' | 'face', id?: BuiltInAvatarId) => void;
      ready: boolean;
    };
  }
}

window.terpsiPreview = {
  focus: (nextMode, id) => {
    mode = nextMode;
    if (id) faceTarget = id;
    applyMode();
  },
  ready: false,
};

const spacing = 0.98;
void Promise.all(
  BUILT_IN_AVATAR_IDS.map(async (id, index) => {
    const preset = BUILT_IN_AVATARS[id];
    const rig = await loadExternalAvatarSource({ name: preset.name, url: preset.url }, false);
    rig.id = id;
    const x = (index - (BUILT_IN_AVATAR_IDS.length - 1) / 2) * spacing;
    const slot = new THREE.Group();
    slot.position.x = x;
    slot.add(rig.root);
    scene.add(slot);
    avatars.set(id, { slot, rig, ctx: createAnimatorContext(), x });
  }),
).then(() => {
  applyMode();
  // Settle all rigs cleanly into natural relaxed idle pose before marking ready
  for (let frame = 0; frame < 45; frame++) {
    for (const { rig, ctx } of avatars.values()) {
      updateAvatarAnimation(rig, baseState, audio, ctx, 0, 0, false, 0.033);
    }
  }
  scene.updateMatrixWorld(true);
  renderer.compile(scene, camera);
  // Render several frames so every 2048px texture and large 400-joint skin buffer is uploaded to GPU
  let warmup = 6;
  const finishWarmup = () => {
    for (const { rig, ctx } of avatars.values()) {
      updateAvatarAnimation(rig, baseState, audio, ctx, 0, 0, false, 0.016);
    }
    renderer.render(scene, camera);
    if (--warmup > 0) {
      requestAnimationFrame(finishWarmup);
    } else {
      window.terpsiPreview.ready = true;
    }
  };
  requestAnimationFrame(finishWarmup);
});

let last = performance.now();
function tick(now: number) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  for (const { rig, ctx } of avatars.values()) {
    updateAvatarAnimation(rig, baseState, audio, ctx, 0.05, 0.02, false, dt);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
