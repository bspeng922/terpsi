import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const executable = process.argv[2];
if (!executable) throw new Error('Usage: node tools/benchmark-desktop.mjs path/to/Terpsi.exe [sampleSeconds] [port]');
const seconds = Number(process.argv[3] ?? 8);
const port = Number(process.argv[4] ?? 9416);
assert.ok(Number.isFinite(seconds) && seconds >= 2 && seconds <= 120, 'Choose a sample duration from 2–120 seconds');
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'Use an available local TCP port');
const origin = 'http://127.0.0.1:' + port;
if (await fetch(origin + '/json/version', { signal: AbortSignal.timeout(700) }).then(() => true, () => false)) {
  throw new Error('The specified DevTools port is already in use');
}

const profileRoot = resolve(tmpdir());
const profile = await mkdtemp(join(profileRoot, 'terpsi-benchmark-'));
assert.equal(dirname(resolve(profile)), profileRoot);
const fullPath = resolve(executable);
const fromSource = /^electron(?:\.exe)?$/i.test(basename(fullPath));
const launchArgs = [...(fromSource ? [process.cwd()] : []), '--user-data-dir=' + profile];
const args = [...launchArgs, '--remote-debugging-port=' + port];
const started = performance.now();
const child = spawn(fullPath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
const exited = once(child, 'exit');
const connections = [];
let stderr = '';
child.stderr.setEncoding('utf8');
child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });

async function waitFor(check, description, timeout = 20000) {
  const deadline = performance.now() + timeout;
  do {
    if (child.exitCode !== null) throw new Error('Terpsi exited while waiting for ' + description);
    const value = await check();
    if (value) return value;
    await delay(80);
  } while (performance.now() < deadline);
  throw new Error('Timed out waiting for ' + description);
}

async function devtools(path) {
  try {
    const response = await fetch(origin + '/json/' + path, { signal: AbortSignal.timeout(1500) });
    return response.ok ? response.json() : null;
  } catch {
    return null;
  }
}

async function connect(url) {
  const socket = new WebSocket(url);
  connections.push(socket);
  await new Promise((accept, reject) => {
    socket.addEventListener('open', accept, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const receiver = pending.get(id);
    if (!receiver) return;
    pending.delete(id);
    if (error) receiver.reject(new Error(error.message));
    else receiver.accept(result);
  });
  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('DevTools closed'));
    pending.clear();
  });
  function send(method, params = {}) {
    return new Promise((accept, reject) => {
      const id = ++sequence;
      pending.set(id, { accept, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  return { send, evaluate };
}

function summarize(before, after, elapsed) {
  const previous = new Map(before.map((item) => [item.id, item.cpuTime]));
  const groups = {};
  for (const { id, type, cpuTime } of after) {
    const delta = cpuTime - (previous.get(id) ?? cpuTime);
    groups[type] = (groups[type] ?? 0) + 100 * delta / elapsed;
  }
  return Object.fromEntries(Object.entries(groups).map(([type, value]) => [type, +value.toFixed(2)]));
}

try {
  const browserInfo = await waitFor(() => devtools('version'), 'browser DevTools');
  const browser = await connect(browserInfo.webSocketDebuggerUrl);
  const targets = async () => (await devtools('list')) ?? [];
  const petTarget = await waitFor(async () => (await targets()).find(({ type, url }) => type === 'page' && url.endsWith('/index.html')), 'main window');
  const pet = await connect(petTarget.webSocketDebuggerUrl);
  await waitFor(() => pet.evaluate(`document.querySelector('[data-rendered-avatar]')?.dataset.renderedAvatar === 'lacrimosa'
    && !document.querySelector('[data-presence=loading]')`), 'initial frame');
  const avatarReadyMs = Math.round(performance.now() - started);
  const version = (await pet.evaluate('window.terpsi.getInfo()')).version;
  await pet.send('Performance.enable');
  const gl = await pet.evaluate(`(() => {
    const stage = document.querySelector('.desktop-canvas canvas');
    const ctx = stage.getContext('webgl2');
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    window.benchmarkFrames = 0;
    window.benchmarkDraws = 0;
    let framebuffer = ctx.getParameter(ctx.DRAW_FRAMEBUFFER_BINDING);
    const bindFramebuffer = ctx.bindFramebuffer;
    ctx.bindFramebuffer = function (target, object) {
      if (target !== this.READ_FRAMEBUFFER) framebuffer = object;
      return bindFramebuffer.call(this, target, object);
    };
    const clear = ctx.clear;
    ctx.clear = function (mask) {
      if (framebuffer === null && mask & this.COLOR_BUFFER_BIT) window.benchmarkFrames++;
      return clear.call(this, mask);
    };
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = ctx[method];
      ctx[method] = function (...args) {
        window.benchmarkDraws++;
        return draw.apply(this, args);
      };
    }
    return ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER);
  })()`);

  async function metrics() {
    const [{ processInfo }, { metrics: perf }, canvas] = await Promise.all([
      browser.send('SystemInfo.getProcessInfo'),
      pet.send('Performance.getMetrics'),
      pet.evaluate(`(() => {
        const canvas = document.querySelector('.desktop-canvas canvas');
        return { frames: window.benchmarkFrames, draws: window.benchmarkDraws, size: [canvas.width, canvas.height] };
      })()`),
    ]);
    return { processInfo, taskTime: perf.find(({ name }) => name === 'TaskDuration')?.value ?? 0, ...canvas, at: performance.now() };
  }
  async function sample(name) {
    await delay(1800);
    const before = await metrics();
    await delay(seconds * 1000);
    const after = await metrics();
    const elapsed = (after.at - before.at) / 1000;
    const cpu = summarize(before.processInfo, after.processInfo, elapsed);
    const frames = after.frames - before.frames;
    const report = {
      scene: name, seconds: +elapsed.toFixed(2),
      rendererTaskMsPerSecond: +((after.taskTime - before.taskTime) * 1000 / elapsed).toFixed(2),
      electronCpuPercentOfOneCore: +Object.values(cpu).reduce((sum, value) => sum + value, 0).toFixed(2),
      cpu, clearedCanvasPerSecond: +(frames / elapsed).toFixed(2), canvasSize: after.size,
      rendererTaskMsPerFrame: frames ? +((after.taskTime - before.taskTime) * 1000 / frames).toFixed(3) : null,
      drawCallsPerFrame: frames ? +((after.draws - before.draws) / frames).toFixed(1) : null,
    };
    console.log(JSON.stringify(report));
  }
  console.log(JSON.stringify({ version, avatarReadyMs, gl }));
  // The first launch can run an entrance and a delayed greeting. Measure
  // steady-state idle after these have finished.
  await delay(8000);
  await waitFor(() => pet.evaluate(`document.querySelector('[data-stage]')?.dataset.stage === 'idle'
    && document.querySelector('[data-action]')?.dataset.action === 'none'
    && !document.querySelector('[data-presence], .desktop-bubble')`), 'silent desktop after the startup greeting');
  await sample('desktop-idle');

  spawn(fullPath, launchArgs, { windowsHide: true, stdio: 'ignore' }).unref();
  const panelTarget = await waitFor(async () => (await targets()).find(({ type, id }) => type === 'page' && id !== petTarget.id), 'partner handbook');
  const panel = await connect(panelTarget.webSocketDebuggerUrl);
  const button = (name) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)})`;
  await waitFor(() => panel.evaluate("document.querySelector('h1')?.textContent.includes('伙伴手册')"), 'handbook content');
  await sample('handbook-idle');
  await panel.evaluate(button('音乐舞台') + '.click()');
  await waitFor(() => panel.evaluate('Boolean(' + button('内置曲库') + ')'), 'music view');
  await panel.evaluate(button('内置曲库') + '.click()');
  await waitFor(() => pet.evaluate("['intro','groove','chorus'].includes(document.querySelector('[data-stage]')?.dataset.stage)"), 'active dance');
  await sample('desktop-dance');

  await panel.evaluate(button('暂停') + '.click()');
  await waitFor(() => pet.evaluate("document.querySelector('[data-stage]')?.dataset.stage === 'idle'"), 'dance to finish');
  await pet.evaluate('window.terpsi.setConcertMode(true)');
  await waitFor(() => pet.evaluate("Boolean(document.querySelector('.concert-header'))"), 'full-screen concert');
  await sample('concert');
  await pet.evaluate('window.terpsi.setConcertMode(false)');
  await waitFor(() => pet.evaluate("!document.querySelector('.concert-header')"), 'return to desktop');

  await panel.evaluate(button('让我休息') + '.click()');
  await waitFor(() => panel.evaluate('Boolean(' + button('叫醒我') + ')'), 'sleep state');
  await sample('sleep');
} catch (error) {
  console.error(error.message, stderr);
  process.exitCode = 1;
} finally {
  for (const connection of connections) connection.close();
  child.kill();
  await Promise.race([exited, delay(1200)]);
  await rm(profile, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
}
