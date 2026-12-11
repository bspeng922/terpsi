import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const executable = process.argv[2];
if (!executable) throw new Error('Usage: node tools/benchmark-desktop.mjs path/to/Terpsi.exe [sampleSeconds] [port] [dance|dance-concert]');
const seconds = Number(process.argv[3] ?? 8);
const port = Number(process.argv[4] ?? 9416);
const danceConcert = process.argv[5] === 'dance-concert';
const danceOnly = process.argv[5] === 'dance' || danceConcert;
const fixedConcertViewport = danceConcert && process.env.TERPSI_BENCHMARK_FIXED_CONCERT_VIEWPORT === '1';
const diagnostics = process.env.TERPSI_BENCHMARK_DIAGNOSTICS;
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
const processSampler = process.platform === 'win32' ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
  while ($null -ne ($line = [Console]::ReadLine())) {
    $mem = Get-Process -Id ($line -split ',') -ErrorAction SilentlyContinue | ForEach-Object {
      [string]$_.Id + ' ' + [string]$_.WorkingSet64 + ' ' + [string]$_.PrivateMemorySize64 + ' ' + [string]$_.TotalProcessorTime.Ticks
    }
    [Console]::WriteLine(($mem -join ';'))
  }
`], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] }) : null;
const processLines = processSampler && createInterface({ input: processSampler.stdout })[Symbol.asyncIterator]();
const child = spawn(fullPath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
const exited = once(child, 'exit');
const connections = [];
const exec = promisify(execFile);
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

async function sampleWindowsProcesses(processInfo) {
  // CDP CPU estimates can decrease between samples on Windows. Use the OS's
  // cumulative process time directly.
  const pids = processInfo.map(({ id }) => id).filter(Number.isSafeInteger).join(',');
  processSampler.stdin.write(pids + '\n');
  const result = await Promise.race([processLines.next(), delay(20000, null, { ref: false })]);
  const at = performance.now();
  if (!result?.value) throw new Error('No process sample from PowerShell');
  const roles = new Map(processInfo.map(({ id, type }) => [id, type]));
  const sampled = [];
  const byProcess = {};
  const toMiB = (bytes) => +(bytes / 1024 ** 2).toFixed(1);
  let workingSet = 0;
  let privateBytes = 0;
  for (const line of result.value.split(';')) {
    const [id, resident, committed, ticks] = line.trim().split(/\s+/).map(Number);
    if (!Number.isSafeInteger(ticks) || !roles.has(id)) throw new Error('Incomplete process sample: ' + line);
    const type = roles.get(id);
    sampled.push({ id, type, cpuTime: ticks / 10_000_000 });
    const group = byProcess[type] ??= { workingSet: 0, privateBytes: 0 };
    group.workingSet += resident;
    group.privateBytes += committed;
    workingSet += resident;
    privateBytes += committed;
  }
  return {
    processInfo: sampled, at,
    memory: {
      workingSetMiB: toMiB(workingSet), privateCommitMiB: toMiB(privateBytes),
      byProcess: Object.fromEntries(Object.entries(byProcess).map(([role, group]) => [role, {
        workingSetMiB: toMiB(group.workingSet), privateCommitMiB: toMiB(group.privateBytes),
      }])),
    },
  };
}

async function measureMemory(processInfo) {
  const pids = processInfo.map(({ id }) => id).filter(Number.isSafeInteger).join(',');
  const options = { windowsHide: true, timeout: 15000 };
  const workingSetMiB = (bytes) => +(bytes / 1024 ** 2).toFixed(1);
  const { stdout } = await exec('ps', ['-o', 'rss=', '-p', pids], options);
  const rss = stdout.trim().split(/\s+/).map(Number).reduce((total, kib) => total + kib, 0);
  return { workingSetMiB: workingSetMiB(rss * 1024) };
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
    window.benchmarkFrameTimes = new Float64Array(65536);
    let framebuffer = ctx.getParameter(ctx.DRAW_FRAMEBUFFER_BINDING);
    const bindFramebuffer = ctx.bindFramebuffer;
    ctx.bindFramebuffer = function (target, object) {
      if (target !== this.READ_FRAMEBUFFER) framebuffer = object;
      return bindFramebuffer.call(this, target, object);
    };
    const clear = ctx.clear;
    ctx.clear = function (mask) {
      if (framebuffer === null && mask & this.COLOR_BUFFER_BIT) {
        window.benchmarkFrameTimes[window.benchmarkFrames++ % window.benchmarkFrameTimes.length] = performance.now();
      }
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
    const [{ processInfo }, { metrics: perf }, heap, canvas] = await Promise.all([
      browser.send('SystemInfo.getProcessInfo'),
      pet.send('Performance.getMetrics'),
      pet.send('Runtime.getHeapUsage'),
      pet.evaluate(`(() => {
        const canvas = document.querySelector('.desktop-canvas canvas');
        return { frames: window.benchmarkFrames, draws: window.benchmarkDraws, size: [canvas.width, canvas.height] };
      })()`),
    ]);
    const processes = processSampler ? await sampleWindowsProcesses(processInfo) : { processInfo, at: performance.now() };
    return { ...processes, taskTime: perf.find(({ name }) => name === 'TaskDuration')?.value ?? 0, heap, ...canvas };
  }
  async function sample(name, sampleSeconds = seconds, warmupMs = 1800) {
    await delay(warmupMs);
    const before = await metrics();
    await delay(sampleSeconds * 1000);
    const after = await metrics();
    const elapsed = (after.at - before.at) / 1000;
    const cpu = summarize(before.processInfo, after.processInfo, elapsed);
    const frames = after.frames - before.frames;
    const frameIntervalsMs = await pet.evaluate(`(() => {
      const times = window.benchmarkFrameTimes;
      const end = ${after.frames};
      const start = Math.max(${before.frames}, window.benchmarkFrames - times.length);
      const intervals = [];
      for (let i = start + 1; i < end; i++) intervals.push(times[i % times.length] - times[(i - 1) % times.length]);
      if (!intervals.length) return null;
      intervals.sort((a, b) => a - b);
      const at = (q) => +intervals[Math.ceil(q * intervals.length) - 1].toFixed(2);
      return { p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
    })()`);
    const report = {
      scene: name, seconds: +elapsed.toFixed(2),
      rendererTaskMsPerSecond: +((after.taskTime - before.taskTime) * 1000 / elapsed).toFixed(2),
      electronCpuPercentOfOneCore: +Object.values(cpu).reduce((sum, value) => sum + value, 0).toFixed(2),
      cpu, clearedCanvasPerSecond: +(frames / elapsed).toFixed(2), canvasSize: after.size,
      rendererTaskMsPerFrame: frames ? +((after.taskTime - before.taskTime) * 1000 / frames).toFixed(3) : null,
      frameIntervalsMs,
      drawCallsPerFrame: frames ? +((after.draws - before.draws) / frames).toFixed(1) : null,
      memory: after.memory ?? await measureMemory(after.processInfo),
      rendererHeapMiB: +(after.heap.usedSize / 1024 ** 2).toFixed(1),
      rendererBackingStorageMiB: +(after.heap.backingStorageSize / 1024 ** 2).toFixed(1),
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
  await sample('desktop-idle', danceOnly ? 2 : seconds);

  spawn(fullPath, launchArgs, { windowsHide: true, stdio: 'ignore' }).unref();
  const panelTarget = await waitFor(async () => (await targets()).find(({ type, id }) => type === 'page' && id !== petTarget.id), 'partner handbook');
  const panel = await connect(panelTarget.webSocketDebuggerUrl);
  const button = (name) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)})`;
  await waitFor(() => panel.evaluate("document.querySelector('h1')?.textContent.includes('伙伴手册')"), 'handbook content');
  if (!danceOnly) await sample('handbook-idle');
  await panel.evaluate(button('音乐舞台') + '.click()');
  await waitFor(() => panel.evaluate('Boolean(' + button('内置曲库') + ')'), 'music view');
  await panel.evaluate(button('内置曲库') + '.click()');
  await waitFor(() => pet.evaluate("['intro','groove','chorus'].includes(document.querySelector('[data-stage]')?.dataset.stage)"), 'active dance');
  await sample('desktop-dance');

  if (diagnostics) {
    await pet.send('Profiler.enable');
    await pet.send('Profiler.start');
    await delay(4000);
    const { profile: cpuProfile } = await pet.send('Profiler.stop');
    await writeFile(resolve(diagnostics + '.cpuprofile'), JSON.stringify(cpuProfile));
    const { data } = await pet.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(resolve(diagnostics + '.png'), Buffer.from(data, 'base64'));
    await pet.send('HeapProfiler.collectGarbage');
    const { heap, processInfo, memory } = await metrics();
    console.log(JSON.stringify({ afterGc: heap, memory: memory ?? await measureMemory(processInfo) }));
  }

  if (process.env.TERPSI_BENCHMARK_RESTORE_CONTEXT) {
    const frames = await pet.evaluate(`(() => {
      const gl = document.querySelector('.desktop-canvas canvas').getContext('webgl2');
      window.benchmarkContext = gl.getExtension('WEBGL_lose_context');
      window.benchmarkContext.loseContext();
      return window.benchmarkFrames;
    })()`);
    await waitFor(() => pet.evaluate("Boolean(document.querySelector('.desktop-webgl-notice'))"), 'WebGL context loss');
    await pet.evaluate('window.benchmarkContext.restoreContext()');
    await waitFor(() => pet.evaluate(`window.benchmarkFrames > ${frames} + 2
      && !document.querySelector('.desktop-webgl-notice')`), 'rendering after context restoration');
    console.log(JSON.stringify({ restoredContext: true }));
  }

  if (!danceOnly || danceConcert) {
    if (!danceConcert) {
      await panel.evaluate(button('暂停') + '.click()');
      await waitFor(() => pet.evaluate("document.querySelector('[data-stage]')?.dataset.stage === 'idle'"), 'dance to finish');
    }
    await pet.evaluate('window.terpsi.setConcertMode(true)');
    await waitFor(() => pet.evaluate("Boolean(document.querySelector('.concert-header'))"), 'full-screen concert');
    if (fixedConcertViewport) {
      await pet.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
    }
    await sample('concert', seconds, 6500);
    await pet.evaluate('window.terpsi.setConcertMode(false)');
    await waitFor(() => pet.evaluate("!document.querySelector('.concert-header')"), 'return to desktop');
    if (fixedConcertViewport) await pet.send('Emulation.clearDeviceMetricsOverride');
  }
  if (!danceOnly) {
    await panel.evaluate(button('让我休息') + '.click()');
    await waitFor(() => panel.evaluate('Boolean(' + button('叫醒我') + ')'), 'sleep state');
    await sample('sleep');
  }
} catch (error) {
  console.error(error.message, stderr);
  process.exitCode = 1;
} finally {
  for (const connection of connections) connection.close();
  processSampler?.stdin.end();
  child.kill();
  await Promise.race([exited, delay(1200)]);
  await rm(profile, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
}
