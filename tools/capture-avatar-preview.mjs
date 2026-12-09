/**
 * Developer utility: renders the procedural avatars through Vite and saves a
 * couple of reference screenshots. Not part of the packaged app.
 *
 *   npx electron tools/capture-avatar-preview.mjs
 */
import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'preview');

app.commandLine.appendSwitch('disable-gpu-sandbox');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  await app.whenReady();
  const server = await createServer({
    root,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const base = server.resolvedUrls.local[0];
  const win = new BrowserWindow({
    width: 1440,
    height: 760,
    show: false,
    backgroundColor: '#12151c',
    webPreferences: { backgroundThrottling: false, offscreen: false },
  });
  win.webContents.setFrameRate(30);
  win.webContents.on('console-message', (event, level, message, line, source) => {
    const text = event?.message ?? message;
    const severity = event?.level ?? level;
    const origin = event?.sourceId ?? source;
    console.log(`[page:${severity}] ${text} (${origin}:${event?.lineNumber ?? line})`);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer gone]', details);
  });
  await win.loadURL(`${base}avatar-preview.html`);

  const deadline = Date.now() + 25000;
  let ready = false;
  while (Date.now() < deadline) {
    ready = await win.webContents
      .executeJavaScript('Boolean(window.terpsiPreview && window.terpsiPreview.ready)')
      .catch(() => false);
    if (ready) break;
    await sleep(250);
  }
  console.log(`preview ready: ${ready}`);
  await sleep(700);

  mkdirSync(output, { recursive: true });
  const capture = async (name) => {
    const image = await win.webContents.capturePage();
    const file = path.join(output, name);
    writeFileSync(file, image.toPNG());
    console.log(`saved ${file}`);
  };

  await capture('avatars-lineup.png');

  await server.close();
  win.destroy();
  app.quit();
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});
