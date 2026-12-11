// Compare the actual WebGL back buffers at identical animation times.
// Run with Electron: electron tools/verify-dance-frames.mjs path/to/baseline [path/to/candidate]
// Set TERPSI_VERIFY_RESTORE_CONTEXT=1 to compare frames after a forced WebGL reset.
import assert from 'node:assert/strict';
import { app, BrowserWindow } from 'electron';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const baseline = process.argv[2];
if (!baseline) throw new Error('Supply the path to the baseline source tree');

async function frames({ avatarId, concertMode, motionId }, checkRestore) {
  const { mountStageRuntime } = await import('/src/scene/stageRuntime.ts');
  const { createInitialDanceState } = await import('/src/engine/danceStateMachine.ts');
  let nativeDance;
  if (motionId) {
    const { getBuiltInMotionMeta } = await import('/src/scene/builtInMotions.ts');
    const { compileChoreography } = await import('/src/scene/choreography.ts');
    const { loadNativeMotionUrl } = await import('/src/scene/nativeMotion.ts');
    const clip = getBuiltInMotionMeta(motionId);
    if (clip.nativeTarget !== avatarId) throw new Error('Native clip target mismatch');
    await loadNativeMotionUrl(clip.nativeUrl);
    nativeDance = compileChoreography({
      name: clip.name, bpm: clip.bpm, loop: true,
      steps: [{ motionId, beats: clip.beats, transition: 0 }],
    });
  }
  let seed = 1986;
  Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
  // GLTF material IDs depend on the order in which asynchronous image loads
  // finish. Keep decode order stable across runs, through the real decoder.
  const blobs = new Map();
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (blob) => {
    const url = createObjectURL(blob);
    if (blob instanceof Blob) blobs.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = (url) => { blobs.delete(url); revokeObjectURL(url); };
  const fetchResource = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const blob = blobs.get(input);
    if (!blob) return fetchResource(input, options);
    const response = new Response();
    response.blob = async () => blob;
    return response;
  };
  const decodeBitmap = window.createImageBitmap.bind(window);
  let decodeQueue = Promise.resolve();
  window.createImageBitmap = (...args) => {
    const decoded = decodeQueue.then(() => decodeBitmap(...args));
    decodeQueue = decoded.catch(() => {});
    return decoded;
  };
  const pending = new Map();
  let nextId = 0;
  let frame = 0;
  let now = 1;
  performance.now = () => now;
  window.requestAnimationFrame = (callback) => { pending.set(++nextId, callback); return nextId; };
  window.cancelAnimationFrame = (id) => pending.delete(id);
  const subscribe = () => () => {};
  const noop = () => {};
  window.terpsi = { onCursor: subscribe, onWalkDirection: subscribe, setInteractive: noop, endDrag: noop };
  const container = document.createElement('div');
  Object.assign(container.style, { width: concertMode ? '960px' : '216px', height: concertMode ? '540px' : '272px' });
  document.body.append(container);
  const checkpoints = [0, 30, 79, 147, 211, 287];
  let modelError;
  let usingFallback = false;
  const runtime = mountStageRuntime({
    container,
    propsRef: { current: {
      musicEngine: {
        onActivity: subscribe,
        sampleFrame: () => {
          const phase = frame % 30 / 30;
          const bass = 0.35 + 0.55 * Math.exp(-4 * phase);
          return {
            isPlaying: true, bass, mid: bass * .74, high: bass * .45, rms: bass * .8,
            bpm: 120, isBeat: phase === 0, beatPhase: phase, energyLevel: 'high',
            bins: Array.from({ length: 48 }, (_, i) => (.5 + .5 * Math.sin(frame / 30 + i)) * bass),
          };
        },
      },
      avatarId, concertMode, concertDance: concertMode ? nativeDance ?? null : null,
      backdropId: 'studio-dusk', showVisualizer: true,
      ecoMode: false, listeningToVoice: false, presence: null,
      onMotionBones: noop, onDancePreview: noop, onAvatarReady: noop, onTelemetry: noop,
      onPetInteract: noop, onScaleWheel: noop,
    } },
    danceStateRef: { current: createInitialDanceState() },
    loadedAvatarIdRef: { current: avatarId },
    onWebglFallback: (fallback) => { usingFallback = fallback; },
    onModelError: (error) => { if (error) modelError = error; },
  });
  try {
    for (let attempt = 0; container.dataset.renderedAvatar !== avatarId; attempt++) {
      if (modelError || usingFallback || attempt >= 300) throw new Error(modelError || 'Avatar did not mount');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const gl = container.querySelector('canvas').getContext('webgl2');
    if (!gl.getContextAttributes().antialias) throw new Error('The frame check requires a hardware WebGL renderer');
    if (nativeDance && !concertMode && !runtime.handle.playDance(nativeDance, false)) throw new Error('Native dance did not start');
    async function restoreContext() {
      const extension = gl.getExtension('WEBGL_lose_context');
      if (!extension) throw new Error('Cannot simulate context loss');
      extension.loseContext();
      for (let attempt = 0; !usingFallback; attempt++) {
        if (attempt >= 300) throw new Error('Context loss was not detected');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      extension.restoreContext();
      for (let attempt = 0; usingFallback; attempt++) {
        if (attempt >= 300) throw new Error('Context was not restored');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (gl.isContextLost()) throw new Error('Context is still lost');
      // Drain errors from resetting the old GL resources before validating
      // the first rendered frames of the restored context.
      while (gl.getError() !== gl.NO_ERROR) { /* clear recovery-time errors */ }
    }
    const snapshots = [];
    for (; frame <= checkpoints.at(-1); frame++) {
      now += 1000 / 60;
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(now);
      if (!checkpoints.includes(frame)) continue;
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const error = gl.getError();
      if (error !== gl.NO_ERROR || !pixels.some((byte) => byte > 0)) {
        throw new Error(`${avatarId} frame ${frame} (${width}x${height}, ${callbacks.length} callbacks) was empty or invalid: GL error ${error}`);
      }
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels));
      snapshots.push({ frame, width, height, hash: Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('') });
      if (checkRestore && frame === 79) await restoreContext();
    }
    return snapshots;
  } finally {
    runtime.dispose();
  }
}

const scenes = [
  { avatarId: 'lacrimosa', concertMode: false },
  { avatarId: 'hitori', concertMode: false },
  { avatarId: 'nanally', concertMode: true },
  { avatarId: 'shibahu', concertMode: true },
  { avatarId: 'lacrimosa', concertMode: false, motionId: 'builtin-lacrimosa-show' },
  { avatarId: 'nanally', concertMode: true, motionId: 'builtin-nanally-skill' },
  { avatarId: 'shibahu', concertMode: true, motionId: 'builtin-shibahu-show' },
];
const onlyAvatar = process.env.TERPSI_VERIFY_AVATAR;
const checkRestore = process.env.TERPSI_VERIFY_RESTORE_CONTEXT === '1';

async function capture(root) {
  const server = await createServer({
    root: resolve(root), logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, preTransformRequests: false },
    plugins: [{
      name: 'terpsi-frame-fixture',
      configureServer(server) {
        server.middlewares.use('/dance-frame-fixture', (_request, response) => {
          response.setHeader('Content-Type', 'text/html');
          response.end('<!doctype html><meta charset="utf-8"><title>Dance frame check</title>');
        });
      },
    }],
  });
  await server.listen();
  const window = new BrowserWindow({ width: 1000, height: 600, show: false, webPreferences: { backgroundThrottling: false } });
  const result = {};
  try {
    for (const scene of scenes) {
      if (onlyAvatar && scene.avatarId !== onlyAvatar) continue;
      const key = scene.motionId ?? scene.avatarId;
      await window.loadURL(server.resolvedUrls.local[0] + 'dance-frame-fixture');
      result[key] = await window.webContents.executeJavaScript(`(${frames.toString()})(${JSON.stringify(scene)}, ${checkRestore})`);
      console.log(`${root}: ${key}: ${result[key].length} frames`);
    }
    return result;
  } finally {
    window.destroy();
    await server.close();
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const before = await capture(baseline);
  const after = await capture(process.argv[3] ?? process.cwd());
  const count = Object.values(before).reduce((total, frames) => total + frames.length, 0);
  assert.ok(count > 0, 'No scene matched the requested avatar');
  for (const [avatar, frames] of Object.entries(before)) assert.deepEqual(after[avatar], frames, `${avatar} displayed pixels differ`);
  console.log(`All ${count} sampled frames are pixel-identical${checkRestore ? ' (including after context restoration)' : ''}.`);
  app.quit();
}).catch((error) => { console.error(error); app.exit(1); });
