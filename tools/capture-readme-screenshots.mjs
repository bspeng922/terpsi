/**
 * CaptureReadmeScreenshots — Launches the real Terpsi Electron app with an isolated
 * temp profile over CDP plus the 4-avatar WebGL studio preview to generate up-to-date
 * PNG screenshots under docs/screenshots/ for README.md.
 *
 * CALLING SPEC:
 *   node tools/capture-readme-screenshots.mjs
 *   Side effects: Writes PNG files into docs/screenshots/ and cleans up its temp profile.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'screenshots');
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const port = 9421;
const origin = `http://127.0.0.1:${port}`;

mkdirSync(outDir, { recursive: true });

async function runPreviewLineup() {
  const proc = spawn(electronExe, [path.join(root, 'tools', 'capture-avatar-preview.mjs'), outDir], {
    cwd: root,
    stdio: 'inherit',
  });
  const [code] = await once(proc, 'exit');
  if (code !== 0) throw new Error(`avatar preview capture failed with code ${code}`);
}

async function fetchJson(pathname) {
  try {
    const res = await fetch(origin + pathname, { signal: AbortSignal.timeout(1500) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
      else resolve(msg.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { ws, send };
}

async function capturePanelTabs() {
  const profile = await mkdtemp(path.join(tmpdir(), 'terpsi-docs-'));
  const child = spawn(electronExe, [root, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const sockets = [];
  try {
    const deadline = Date.now() + 25_000;
    let mainTarget = null;
    while (Date.now() < deadline) {
      const targets = await fetchJson('/json/list');
      mainTarget = targets?.find((t) => t.type === 'page' && t.url && !t.url.startsWith('devtools://'));
      if (mainTarget) break;
      await delay(150);
    }
    if (!mainTarget) throw new Error('Timed out waiting for Terpsi main renderer');

    const mainCdp = await connectCdp(mainTarget.webSocketDebuggerUrl);
    sockets.push(mainCdp.ws);

    // Wait for window.terpsi and open the companion handbook popup
    for (let i = 0; i < 60; i++) {
      const ready = await mainCdp.send('Runtime.evaluate', {
        expression: 'Boolean(window.terpsi && document.querySelector("[data-testid=terpsi-canvas-stage]"))',
        returnByValue: true,
      });
      if (ready.result?.value) break;
      await delay(200);
    }
    await delay(1200);

    // Trigger single-instance handbook open just like double-clicking the app icon
    spawn(electronExe, [root, `--user-data-dir=${profile}`], { cwd: root, windowsHide: true, stdio: 'ignore' }).unref();

    let panelTarget = null;
    const panelDeadline = Date.now() + 15_000;
    while (Date.now() < panelDeadline) {
      const targets = await fetchJson('/json/list');
      panelTarget = targets?.find((t) => t.type === 'page' && t.id !== mainTarget.id && !t.url.startsWith('devtools://'));
      if (panelTarget) break;
      await delay(150);
    }
    if (!panelTarget) throw new Error('Timed out waiting for Terpsi panel window');

    const panelCdp = await connectCdp(panelTarget.webSocketDebuggerUrl);
    sockets.push(panelCdp.ws);
    await panelCdp.send('Page.enable');
    for (let i = 0; i < 60; i++) {
      const hasH1 = await panelCdp.send('Runtime.evaluate', {
        expression: "Boolean(document.querySelector('h1'))",
        returnByValue: true,
      });
      if (hasH1.result?.value) break;
      await delay(150);
    }
    // Force English UI locale for README screenshots regardless of host OS language
    await panelCdp.send('Runtime.evaluate', {
      expression: `(() => {
        const trigger = document.querySelector('[data-testid="locale-switcher"]');
        if (!trigger) return false;
        trigger.click();
        return true;
      })()`,
      returnByValue: true,
    });
    await delay(200);
    await panelCdp.send('Runtime.evaluate', {
      expression: `document.querySelector('[data-locale="en"]')?.click(); true;`,
      returnByValue: true,
    });
    await delay(500);
    await panelCdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1120,
      height: 760,
      deviceScaleFactor: 1.5,
      mobile: false,
    });

    const clickBtn = (label) =>
      `([...document.querySelectorAll('button')].find(b => b.textContent.trim().includes(${JSON.stringify(label)})))?.click(); true;`;

    const waitAndShot = async (clicks, fileName) => {
      for (const label of clicks) {
        await panelCdp.send('Runtime.evaluate', { expression: clickBtn(label), returnByValue: true });
        await delay(450);
      }
      await panelCdp.send('Runtime.evaluate', { expression: 'window.scrollTo(0, 0); true;', returnByValue: true });
      await delay(350);
      const shot = await panelCdp.send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(outDir, fileName);
      writeFileSync(file, Buffer.from(shot.data, 'base64'));
      console.log(`saved ${file}`);
    };

    await waitAndShot(['My Companion', 'Avatar & Motions'], 'panel-avatars.png');
    await waitAndShot(['Skill Tree'], 'panel-skills.png');
    await waitAndShot(['Music Stage'], 'panel-music.png');

    // Start built-in track and enter real fullscreen 3D concert stage for stage screenshot
    await panelCdp.send('Runtime.evaluate', { expression: clickBtn('Built-in Tracks'), returnByValue: true });
    await delay(300);
    await panelCdp.send('Runtime.evaluate', { expression: clickBtn('Starlight Chorus'), returnByValue: true });
    await delay(400);
    await mainCdp.send('Page.enable');
    await mainCdp.send('Runtime.evaluate', {
      expression: 'window.terpsi.setConcertMode(true); true;',
      returnByValue: true,
    });
    await delay(2200);
    const stageShot = await mainCdp.send('Page.captureScreenshot', { format: 'png' });
    const stageFile = path.join(outDir, 'concert-stage.png');
    writeFileSync(stageFile, Buffer.from(stageShot.data, 'base64'));
    console.log(`saved ${stageFile}`);
    await mainCdp.send('Runtime.evaluate', {
      expression: 'window.terpsi.setConcertMode(false); true;',
      returnByValue: true,
    });
  } finally {
    for (const ws of sockets) {
      try { ws.close(); } catch { /* ignore */ }
    }
    child.kill();
    await delay(400);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

await runPreviewLineup();
await capturePanelTabs();
