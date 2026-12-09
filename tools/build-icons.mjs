/**
 * Rasterizes the brand SVGs into the PNG/ICO files Electron and the installer
 * expect. Runs headless through Electron so no native image toolchain is
 * required.
 *
 *   npx electron tools/build-icons.mjs
 */
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'assets');

const ICON_SIZES = [512, 256, 192, 128, 96, 64, 48, 40, 32, 24, 20, 16];
const ICO_SIZES = [256, 128, 64, 48, 32, 16];
const TRAY_SIZES = [32, 16];

/** Packs PNG buffers into a Windows .ico container. */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const directory = Buffer.alloc(16 * images.length);
  let offset = header.length + directory.length;
  images.forEach((image, index) => {
    const entry = index * 16;
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, entry);
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, entry + 1);
    directory.writeUInt8(0, entry + 2);
    directory.writeUInt8(0, entry + 3);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(image.buffer.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += image.buffer.length;
  });

  return Buffer.concat([header, directory, ...images.map((image) => image.buffer)]);
}

async function renderPng(window, svg, size) {
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const result = await window.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = ${JSON.stringify(dataUrl)};
    if (image.decode) await image.decode();
    else await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });
    const canvas = document.createElement('canvas');
    canvas.width = ${size};
    canvas.height = ${size};
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, ${size}, ${size});
    return canvas.toDataURL('image/png');
  })()`);
  return Buffer.from(result.slice(result.indexOf(',') + 1), 'base64');
}

async function main() {
  await app.whenReady();
  const window = new BrowserWindow({
    width: 64,
    height: 64,
    show: false,
    webPreferences: { backgroundThrottling: false },
  });
  await window.loadURL('data:text/html,<html><body></body></html>');

  const iconSvg = readFileSync(path.join(assets, 'icon.svg'), 'utf8');
  const traySvg = readFileSync(path.join(assets, 'tray.svg'), 'utf8');

  const rendered = new Map();
  for (const size of ICON_SIZES) {
    const buffer = await renderPng(window, iconSvg, size);
    rendered.set(size, buffer);
    writeFileSync(path.join(assets, `icon-${size}.png`), buffer);
    console.log(`icon-${size}.png`);
  }
  writeFileSync(path.join(assets, 'icon.png'), rendered.get(512));
  writeFileSync(path.join(assets, 'icon.ico'), buildIco(
    ICO_SIZES.map((size) => ({ size, buffer: rendered.get(size) })),
  ));
  console.log('icon.png, icon.ico');

  for (const size of TRAY_SIZES) {
    const buffer = await renderPng(window, traySvg, size);
    writeFileSync(path.join(assets, size === 32 ? 'tray.png' : `tray-${size}.png`), buffer);
    console.log(size === 32 ? 'tray.png' : `tray-${size}.png`);
  }

  window.destroy();
  app.quit();
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});
