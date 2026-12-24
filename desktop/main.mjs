/**
 * MainProcess — Slim Electron desktop pet lifecycle orchestrator coordinating transparent pet window,
 * control panel window, tray/shortcuts, secure IPC routing, native audio sidecar, and companion services.
 *
 * CALLING SPEC:
 *   Entry point for Electron main process. Delegates geometry to `window-geometry.mjs`,
 *   atomic storage/encryption to `storage-io.mjs`, and companion/AI/MCP/audio to domain modules.
 *   Side effects: Creates BrowserWindows, Tray, global shortcut, IPC handlers, and native sidecar.
 */
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, powerMonitor, safeStorage, screen, shell, systemPreferences, Tray } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAiService, EMPTY_SETTINGS, normalizeSettings, publicSettings } from './ai.mjs';
import { registerCompanionFeatures } from './companion-ipc.mjs';
import { createCustomAvatarStore } from './custom-avatars.mjs';
import { desktopMenuLabels, detectSystemLocale, normalizeLocale } from './desktop-i18n.mjs';
import { safeMoveFile } from './file-skill.mjs';
import { registerLoginItemSettings } from './login-items.mjs';
import { callCompanionSkill, callMcpTool, closeAllMcpSessions, probeMcp } from './mcp.mjs';
import { registerMicrophonePermissions } from './microphone-permissions.mjs';
import { BASE_STAGE_HEIGHT, BUBBLE_BAND, clampPetScale, fitPetScale } from './pet-layout.mjs';
import { protectKey, readJson, saveJson, unprotectKey } from './storage-io.mjs';
import { createSystemAudioCapture } from './system-audio.mjs';
import { openUpdateDialog } from './update-dialog.mjs';
import { createUpdateClient, prepareMacUpdate } from './update-install.mjs';
import { createUpdater } from './updater.mjs';
import { registerWakeService } from './wake-service.mjs';
import { computeEdgeState, contains, defaultPosition, EDGE_OVERHANG, fitPosition, getDisplayWorkArea, layoutMetrics, nextCursorPoll } from './window-geometry.mjs';
import { applyPetWindowLayer, createTopmostKeepAlive } from './window-layer.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const rendererFile = path.join(root, 'dist', 'index.html');
const isDev = !app.isPackaged && process.argv.includes('--dev');
const chatShortcut = 'Alt+Shift+Space';
const appId = 'com.terpsi.desktop';
const isMac = process.platform === 'darwin';
const [macMajor, macMinor] = isMac ? process.getSystemVersion().split('.').map(Number) : [];
const supportsSystemAudio = process.platform === 'win32' || (isMac && (macMajor > 14 || (macMajor === 14 && macMinor >= 2)));
const EXIT_ANIMATION_TIMEOUT_MS = 2600;

app.setName('Terpsi');
if (process.platform === 'win32') app.setAppUserModelId(appId);

const state = {
  pet: null, panel: null, tray: null, vite: null,
  rendererUrl: '', desktopFile: '', desktop: {}, settings: EMPTY_SETTINGS,
  awake: true, interactive: false, ready: false, entrancePlayed: false,
  updater: null, updateBusy: false, updateSaved: null, updateDialog: null, preparingUpdate: false,
  quitting: false, suspended: false, pendingShowPanel: false,
  exitTimer: undefined, drag: null, previousPoint: null, idleCursor: null, mouseTimer: undefined,
  positionTimer: undefined, previousEdgeState: null, shortcutRegistered: false,
  systemAudio: null, systemAudioEnabled: false, concertWindow: null, alwaysOnTop: true,
  roamEnabled: false, roamNextAt: null, roaming: null,
  realtimeRequest: undefined, transcription: undefined,
  companion: null, wakeService: null, companionName: 'Terpsi', locale: 'en',
  lastRendererRecovery: -Infinity,
  sessionAbort: new AbortController(),
  skillRequests: new Map(),
  petLayout: { requestedScale: 1, scale: 1, showBubble: false, showChat: false, placement: 'top' },
};

const ai = createAiService(() => state.settings, (value) => unprotectKey(safeStorage, value));
const topmost = createTopmostKeepAlive(() => state.pet, () => state.alwaysOnTop && state.ready && state.awake && !state.concertWindow && !state.suspended && !state.quitting);
const syncPetLayer = () => { applyPetWindowLayer(state.pet, { alwaysOnTop: state.alwaysOnTop, concertMode: Boolean(state.concertWindow) }); topmost.sync(); };

function send(channel, ...args) {
  if (state.pet && !state.pet.isDestroyed() && !state.pet.webContents.isCrashed()) {
    state.pet.webContents.send(channel, ...args);
  }
}

function syncSystemAudio() {
  if (!state.preparingUpdate && state.systemAudioEnabled && state.ready && state.awake && !state.suspended && !state.exitTimer && !state.quitting) {
    state.systemAudio?.start();
  } else {
    state.systemAudio?.stop();
  }
}

function isTrusted(event) {
  return Boolean(state.pet && !state.pet.isDestroyed() && event.sender === state.pet.webContents
    && event.senderFrame?.url === state.rendererUrl && event.senderFrame.parent === null);
}

function handle(channel, action) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrusted(event)) return { error: '无权调用桌面接口' };
    try {
      return { data: await action(...args) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : '桌面操作失败' };
    }
  });
}

function listen(channel, action) {
  ipcMain.on(channel, (event, ...args) => {
    if (isTrusted(event) && (!state.exitTimer || channel === 'desktop:exit-finished')) action(...args);
  });
}

function currentMetrics() { return layoutMetrics(state.petLayout); }

function fitPoint(point, metrics = currentMetrics(), area = getDisplayWorkArea(screen, point, metrics)) {
  return fitPosition(point, metrics, area);
}

function publishEdgeState() {
  if (!state.ready || !state.pet || state.pet.isDestroyed() || state.concertWindow) return;
  const bounds = state.pet.getBounds();
  const metrics = currentMetrics();
  const area = getDisplayWorkArea(screen, bounds, metrics);
  const edge = computeEdgeState(bounds, state.petLayout, metrics, area);
  const prev = state.previousEdgeState;
  const sameOverhang = prev && Object.keys(edge.overhang).every((k) => edge.overhang[k] === prev.overhang[k]);
  if (sameOverhang && edge.scale === prev.scale && edge.bubblePlacement === prev.bubblePlacement
    && edge.edges.length === prev.edges.length && edge.edges.every((e, i) => e === prev.edges[i])) return;
  state.previousEdgeState = edge;
  send('desktop:edge-state', edge);
}

function setInteractive(value) {
  if (state.interactive === value) return;
  state.interactive = value;
  state.pet?.setIgnoreMouseEvents(!state.interactive);
}

function stopRoaming() {
  state.roamNextAt = null;
  if (!state.roaming) return;
  state.roaming = null;
  send('desktop:walk-direction', null);
}

function applyPetLayout(nextInput) {
  if (!state.pet || state.pet.isDestroyed()) return;
  const nextRequest = {
    scale: clampPetScale(nextInput?.scale ?? state.petLayout.requestedScale),
    showBubble: Boolean(nextInput?.showBubble ?? state.petLayout.showBubble),
    showChat: Boolean(nextInput?.showChat ?? state.petLayout.showChat),
  };
  if (state.concertWindow) {
    state.concertWindow.nextLayout = nextRequest;
    return;
  }
  const prevMetrics = currentMetrics();
  const prevBounds = state.pet.getBounds();
  const stageCenterX = prevBounds.x + prevBounds.width / 2;
  const stageBottomY = prevBounds.y + prevMetrics.topPad + prevMetrics.stageHeight;
  const area = getDisplayWorkArea(screen, prevBounds, prevMetrics);
  const nextBase = {
    ...nextRequest,
    requestedScale: nextRequest.scale,
    scale: fitPetScale({ scale: nextRequest.scale, showBubble: true, showChat: true }, area),
    placement: 'top',
  };
  const desiredStageTopY = stageBottomY - Math.round(BASE_STAGE_HEIGHT * nextBase.scale);
  if (desiredStageTopY - BUBBLE_BAND < area.y - EDGE_OVERHANG.top) {
    nextBase.placement = 'bottom';
  }
  state.petLayout = nextBase;
  const nextMetrics = currentMetrics();
  const rawPoint = {
    x: Math.round(stageCenterX - nextMetrics.width / 2),
    y: Math.round(stageBottomY - nextMetrics.stageHeight - nextMetrics.topPad),
  };
  const fitted = fitPosition(rawPoint, nextMetrics, area);
  if (prevBounds.x !== fitted.x || prevBounds.y !== fitted.y
    || prevBounds.width !== nextMetrics.width || prevBounds.height !== nextMetrics.height) {
    stopRoaming();
    state.pet.setBounds({ ...fitted, width: nextMetrics.width, height: nextMetrics.height });
    if (state.drag) state.drag = { cursor: screen.getCursorScreenPoint(), window: fitted };
  }
  publishEdgeState();
}

function movePet(point) {
  if (state.concertWindow || !state.pet || state.pet.isDestroyed()) return;
  const metrics = currentMetrics();
  const { x, y } = fitPoint(point, metrics);
  // Use setBounds (not setPosition) to avoid Win32 mixed-DPI multi-monitor dimension drift
  state.pet.setBounds({ x, y, width: metrics.width, height: metrics.height });
  publishEdgeState();
}

function moveDraggedPet(cursor) {
  movePet({ x: state.drag.window.x + cursor.x - state.drag.cursor.x, y: state.drag.window.y + cursor.y - state.drag.cursor.y });
}

function savePosition(required = false) {
  clearTimeout(state.positionTimer);
  if (!state.pet || state.pet.isDestroyed()) return;
  const metrics = currentMetrics();
  const bounds = state.concertWindow?.bounds ?? state.pet.getBounds();
  const next = { position: { x: bounds.x + metrics.sidePad, y: bounds.y + metrics.topPad } };
  if (state.desktop.position?.x === next.position.x && state.desktop.position?.y === next.position.y) return;
  try {
    saveJson(state.desktopFile, next);
    state.desktop = next;
  } catch (error) {
    if (required) throw error;
    console.error('无法保存角色位置', error.message);
  }
}

function schedulePositionSave() {
  clearTimeout(state.positionTimer);
  state.positionTimer = setTimeout(savePosition, 300);
}

function fitConcertWindow() {
  stopRoaming();
  if (!state.concertWindow) {
    applyPetLayout();
    return;
  }
  const display = screen.getAllDisplays().find(({ id }) => id === state.concertWindow.displayId)
    ?? screen.getDisplayMatching(state.concertWindow.bounds);
  state.concertWindow.displayId = display.id;
  state.pet?.setBounds(display.bounds);
}

function setConcertMode(enabled) {
  if (typeof enabled !== 'boolean' || enabled === Boolean(state.concertWindow)) return;
  if (enabled) {
    if (!state.ready || !state.awake || state.drag) return;
    const bounds = state.pet.getBounds();
    state.concertWindow = { bounds, displayId: screen.getDisplayMatching(bounds).id, nextLayout: undefined };
    stopRoaming();
    state.previousPoint = null;
    setInteractive(true);
    syncPetLayer();
    fitConcertWindow();
    state.pet.focus();
    state.wakeService?.stop();
    state.transcription?.controller.abort();
    state.realtimeRequest?.controller.abort();
  } else {
    const { bounds, nextLayout } = state.concertWindow;
    state.concertWindow = null;
    syncPetLayer();
    state.pet.setBounds(bounds);
    applyPetLayout(nextLayout);
    state.previousPoint = null;
    setInteractive(false);
  }
  send('desktop:concert-mode', enabled);
  if (!enabled) void state.updater?.review();
  state.tray?.setContextMenu(openMenu());
  cursorTick();
}

function showControl(tab) {
  if (state.exitTimer || state.quitting) return;
  if (!state.ready) {
    if (state.pet && !state.pet.isDestroyed() && state.pet.webContents.isCrashed()) state.pet.reload();
    return;
  }
  setConcertMode(false);
  send('desktop:open-panel', tab);
}

function toggleDesktopChat() {
  if (!state.ready || !state.pet || state.pet.isDestroyed() || state.exitTimer || state.quitting) return;
  setConcertMode(false);
  if (!state.awake) {
    state.awake = true;
    state.tray?.setContextMenu(openMenu());
    state.pet.show();
    state.pet.focus();
    syncSystemAudio();
    cursorTick();
    send('desktop:toggle-chat', true);
    return;
  }
  const nextOpen = !state.petLayout.showChat;
  if (nextOpen) {
    state.pet.show();
    state.pet.focus();
  }
  send('desktop:toggle-chat', nextOpen);
}

function showPanelWindow() {
  if (state.panel && !state.panel.isDestroyed()) {
    state.pendingShowPanel = false;
    if (state.panel.isMinimized()) state.panel.restore();
    state.panel.show();
    state.panel.focus();
  } else {
    // Handle IPC race where showPanel arrives before did-create-window binds state.panel
    state.pendingShowPanel = true;
  }
}

function openMenu() {
  const labels = desktopMenuLabels(state.locale, state);
  const update = state.updater?.getStatus();
  const ready = update?.phase === 'ready';
  return Menu.buildFromTemplate([
    ...(state.concertWindow ? [{ label: labels.exitConcert, click: () => setConcertMode(false) }] : []),
    { label: labels.handbook, click: () => showControl() },
    { label: labels.chat, click: () => toggleDesktopChat() },
    { label: labels.sleep, click: () => send('desktop:toggle-sleep') },
    { label: labels.alwaysOnTop, type: 'checkbox', checked: state.alwaysOnTop, click: () => send('desktop:toggle-always-on-top') },
    { type: 'separator' },
    ...(update ? [{
      label: ready ? `${labels.reviewUpdate} · ${update.version}` : labels.checkUpdate,
      enabled: update.phase !== 'installing',
      click: () => {
        if (ready) void state.updater.review(true);
        else { showControl('about'); void state.updater.check(); }
      },
    }] : []),
    { label: labels.quit, click: () => app.quit() },
  ]);
}

function tickRoaming() {
  if (!state.roamEnabled || state.interactive || state.drag || state.petLayout.showBubble || state.petLayout.showChat) {
    stopRoaming();
    return;
  }
  const now = performance.now();
  if (state.roamNextAt === null) state.roamNextAt = now + 5_000 + Math.random() * 6_000;
  if (now < state.roamNextAt) return;
  if (!state.roaming) {
    const start = state.pet.getBounds();
    const area = screen.getDisplayMatching(start).workArea;
    const scale = state.petLayout.scale;
    const pickAxis = (origin, min, max, radius) => {
      const clamp = (v) => Math.max(min, Math.min(max, v));
      return Math.round(clamp(origin - radius * scale) + Math.random() * (clamp(origin + radius * scale) - clamp(origin - radius * scale)));
    };
    const dx = pickAxis(start.x, area.x, area.x + area.width - start.width, 260) - start.x;
    const dy = pickAxis(start.y, area.y, area.y + area.height - start.height, 170) - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 60 * scale) { stopRoaming(); return; }
    state.roaming = { start, dx, dy, startTime: now, duration: distance / (55 * scale) * 1000 };
    send('desktop:walk-direction', Math.atan2(dx, dy));
  }
  const { start, dx, dy, startTime, duration } = state.roaming;
  const progress = Math.min(1, (now - startTime) / duration);
  if (progress > 0) {
    state.pet.setBounds({
      x: Math.round(start.x + dx * progress),
      y: Math.round(start.y + dy * progress),
      width: start.width,
      height: start.height,
    });
  }
  if (progress === 1) stopRoaming();
}

function cursorTick() {
  clearTimeout(state.mouseTimer);
  if (state.quitting || state.exitTimer || !state.ready || !state.awake || !state.pet?.isVisible() || state.concertWindow) return;
  const cursor = screen.getCursorScreenPoint();
  if (state.drag) moveDraggedPet(cursor);
  tickRoaming();
  const bounds = state.pet.getContentBounds();
  const panelBlocking = Boolean(state.panel && !state.panel.isDestroyed() && state.panel.isVisible() && !state.panel.isMinimized() && contains(state.panel.getBounds(), cursor));
  const point = { x: cursor.x - bounds.x, y: cursor.y - bounds.y, overPanel: panelBlocking };
  const poll = nextCursorPoll(point, bounds, cursor, state.idleCursor, Boolean(state.drag || state.roaming));
  state.idleCursor = poll.idleCursor;
  state.mouseTimer = setTimeout(cursorTick, poll.delay);
  if (!poll.nearby) {
    if (!state.previousPoint) return;
    state.previousPoint = null;
    send('desktop:cursor', null);
    return;
  }
  if (state.previousPoint?.x !== point.x || state.previousPoint?.y !== point.y || state.previousPoint?.overPanel !== point.overPanel) {
    state.previousPoint = point;
    send('desktop:cursor', point);
  }
}

function iconDirectory() {
  return app.isPackaged ? path.join(process.resourcesPath, 'assets') : path.join(root, 'assets');
}
function loadIcon(name) {
  const image = nativeImage.createFromPath(path.join(iconDirectory(), name));
  return image.isEmpty() ? null : image;
}
function createTrayIcon(fallback) {
  const icon = loadIcon('tray.png');
  if (!isMac || !icon) return icon ?? fallback;
  const template = loadIcon('tray-16.png');
  if (!template) return icon;
  template.addRepresentation({ scaleFactor: 2, buffer: icon.toPNG() });
  template.setTemplateImage(true);
  return template;
}
function systemAudioPath() {
  const filename = isMac ? 'terpsi-system-audio' : 'terpsi-system-audio.exe';
  if (app.isPackaged) return path.join(process.resourcesPath, filename);
  const architecture = isMac ? ['macos', process.arch] : ['x86_64-pc-windows-msvc', 'release'];
  return path.join(root, 'native', 'system-audio', 'target', ...architecture, filename);
}
function moveFile(from, to) {
  const helper = systemAudioPath();
  if (!supportsSystemAudio || !existsSync(helper)) return safeMoveFile(from, to);
  return new Promise((resolve, reject) => {
    execFile(helper, ['--move-file', path.toNamespacedPath(from), path.toNamespacedPath(to)], { windowsHide: true, timeout: 10_000 }, (error) => {
      if (error) reject(new Error('移动失败，请检查文件是否被占用、目标是否已存在或是否在同一卷。'));
      else resolve();
    });
  });
}

function abortAuxiliaryRequests() {
  state.sessionAbort.abort(new Error('会话已重置。'));
  state.sessionAbort = new AbortController();
  state.realtimeRequest?.controller.abort();
  state.transcription?.controller.abort();
  for (const controller of state.skillRequests.values()) controller.abort();
  state.skillRequests.clear();
}

function finishAnimatedQuit(forceClose = false) {
  if (!state.exitTimer) return;
  clearTimeout(state.exitTimer);
  state.exitTimer = undefined;
  state.quitting = true;
  if (forceClose) {
    savePosition();
    if (state.panel && !state.panel.isDestroyed()) state.panel.destroy();
    if (state.pet && !state.pet.isDestroyed()) state.pet.destroy();
  }
  app.quit();
}

function animateQuit() {
  state.exitTimer = setTimeout(() => finishAnimatedQuit(true), EXIT_ANIMATION_TIMEOUT_MS);
  clearTimeout(state.mouseTimer);
  state.drag = null;
  state.previousPoint = null;
  stopRoaming();
  setConcertMode(false);
  applyPetLayout({ scale: state.petLayout.requestedScale, showBubble: false, showChat: false });
  setInteractive(false);
  send('desktop:cursor', null);
  state.panel?.hide();
  abortAuxiliaryRequests();
  state.systemAudio?.stop();
  state.wakeService?.dispose();
  if (state.awake) state.pet?.showInactive();
  send('desktop:exit-requested');
}

async function promptUpdate(version) {
  if (state.updateDialog) {
    state.updateDialog.focus();
    return state.updateDialog.promise;
  }
  const labels = desktopMenuLabels(state.locale, state);
  const tag = String(version).startsWith('v') ? version : `v${version}`;
  const controller = openUpdateDialog({
    BrowserWindow,
    screen,
    parent: state.panel,
    anchorBounds: state.pet && !state.pet.isDestroyed() ? state.pet.getBounds() : undefined,
    iconPath: path.join(iconDirectory(), 'icon.svg'),
    icon: loadIcon('icon.png') ?? undefined,
    locale: state.locale,
    currentVersion: app.getVersion(),
    nextVersion: version,
    labels,
    onOpenNotes: () => void shell.openExternal(`https://github.com/bspeng922/terpsi/releases/tag/${encodeURIComponent(tag)}`),
  });
  state.updateDialog = controller;
  try {
    return await controller.promise;
  } finally {
    if (state.updateDialog === controller) state.updateDialog = null;
  }
}

async function installUpdate(target, active) {
  const staged = isMac ? await prepareMacUpdate(target) : null;
  try {
    if (!active()) return staged?.cancel();
    state.preparingUpdate = true;
    const saved = await new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 5000);
      state.updateSaved = value => { clearTimeout(timer); resolve(value); };
      send('update:prepare');
    });
    if (!saved) throw Object.assign(new Error('Cannot save preferences'), { code: 'ERR_UPDATE_SAVE' });
    savePosition(true);
    await state.systemAudio?.stopAndWait();
    if (!active()) return staged?.cancel();
    // Bypass both before-quit's animation and the panel's close-to-hide behavior.
    state.quitting = true;
    if (staged) {
      await staged.commit();
      app.quit();
    } else {
      let error;
      const onError = value => { error = value; };
      target.client.once('error', onError);
      try { target.client.quitAndInstall(true, true); }
      finally { target.client.off('error', onError); }
      if (error) throw error;
    }
  } catch (error) {
    staged?.cancel();
    if (active()) {
      state.quitting = false;
      state.preparingUpdate = false;
      syncSystemAudio();
    }
    throw error;
  } finally { state.updateSaved = null; }
}

function registerUpdates(userDir) {
  const supported = app.isPackaged && ((isMac && process.arch === 'arm64')
    || (process.platform === 'win32' && process.arch === 'x64'
      && existsSync(path.join(path.dirname(process.execPath), 'Uninstall Terpsi.exe'))));
  if (supported) {
    let previousPhase;
    state.updater = createUpdater({
      platform: process.platform, version: app.getVersion(), userDir,
      createClient: createUpdateClient, prompt: promptUpdate, install: installUpdate,
      canPrompt: () => state.ready && !state.updateBusy && !state.concertWindow && !state.suspended && !state.exitTimer && !state.quitting,
      publish(status) {
        send('update:status', status);
        if (previousPhase !== status.phase) state.tray?.setContextMenu(openMenu());
        if (previousPhase === 'installing' && status.phase === 'error') showControl('about');
        previousPhase = status.phase;
      },
    });
  }
  handle('update:status', () => state.updater?.getStatus() ?? { phase: 'unavailable' });
  handle('update:check', () => { void state.updater?.check(); });
  handle('update:review', () => {
    if (state.updateDialog) { state.updateDialog.focus(); return; }
    return state.updater?.review(true);
  });
  handle('update:releases', () => shell.openExternal('https://github.com/bspeng922/terpsi/releases/latest'));
  listen('update:prepared', saved => state.updateSaved?.(saved === true));
  listen('update:busy', busy => {
    state.updateBusy = busy === true;
    if (!state.updateBusy) void state.updater?.review();
  });
}

async function start() {
  state.locale = detectSystemLocale(app.getLocale());
  const userDir = app.getPath('userData');
  const aiFile = path.join(userDir, 'ai-settings.json');
  const customAvatars = createCustomAvatarStore(userDir);
  state.desktopFile = path.join(userDir, 'desktop.json');
  state.desktop = readJson(state.desktopFile, {});
  state.settings = readJson(aiFile, EMPTY_SETTINGS);
  if (!Array.isArray(state.settings.providers) || !state.settings.defaults) state.settings = EMPTY_SETTINGS;

  if (isDev) {
    const { createServer } = await import('vite');
    state.vite = await createServer({ root, server: { host: '127.0.0.1', port: 0 } });
    await state.vite.listen();
    state.rendererUrl = state.vite.resolvedUrls.local[0];
  } else {
    state.rendererUrl = pathToFileURL(rendererFile).href;
  }

  const initialMetrics = currentMetrics();
  const pos = state.desktop.position;
  const initial = Number.isFinite(pos?.x) && Number.isFinite(pos?.y)
    ? { x: pos.x - initialMetrics.sidePad, y: pos.y - initialMetrics.topPad }
    : defaultPosition(screen.getPrimaryDisplay(), state.petLayout);
  const icon = loadIcon('icon.png') ?? undefined;
  const trayIcon = createTrayIcon(icon);
  if (isMac) {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  }

  state.pet = new BrowserWindow({
    width: initialMetrics.width,
    height: initialMetrics.height,
    ...fitPoint(initial, initialMetrics),
    icon, frame: false, transparent: true, alwaysOnTop: true,
    resizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, show: false, hasShadow: false,
    acceptFirstMouse: isMac,
    enableLargerThanScreen: isMac,
    webPreferences: {
      preload: path.join(root, 'desktop', 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      devTools: isDev,
      additionalArguments: supportsSystemAudio ? ['--terpsi-system-audio'] : [],
    },
  });

  state.pet.setIgnoreMouseEvents(true);
  if (supportsSystemAudio) {
    state.systemAudio = createSystemAudioCapture(systemAudioPath(), send);
  }
  state.pet.on('move', () => {
    schedulePositionSave();
    publishEdgeState();
  });
  state.pet.on('blur', () => {
    if (state.drag) {
      state.drag = null;
      applyPetLayout();
    }
    if (state.alwaysOnTop && !state.concertWindow) topmost.reassert(true);
  });
  state.pet.on('close', (event) => {
    if (state.quitting) return;
    event.preventDefault();
    app.quit();
  });
  state.pet.webContents.on('will-navigate', (event) => event.preventDefault());
  state.pet.webContents.on('before-input-event', (event, input) => {
    if (state.concertWindow && input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      setConcertMode(false);
    }
  });

  const resetRenderer = () => {
    if (state.exitTimer) { finishAnimatedQuit(true); return; }
    state.ready = false;
    state.awake = true;
    state.pendingShowPanel = false;
    state.wakeService?.dispose();
    abortAuxiliaryRequests();
    setConcertMode(false);
    state.systemAudioEnabled = false;
    syncSystemAudio();
    state.drag = null;
    state.previousPoint = null;
    state.previousEdgeState = null;
    setInteractive(false);
    state.panel?.destroy();
    state.roamEnabled = false;
    stopRoaming();
    cursorTick();
  };
  state.pet.webContents.on('did-start-loading', resetRenderer);
  state.pet.webContents.on('render-process-gone', (_event, { reason }) => {
    if (state.quitting) return;
    if (state.exitTimer) { finishAnimatedQuit(true); return; }
    resetRenderer();
    state.pet.hide();
    if (reason === 'clean-exit' || performance.now() - state.lastRendererRecovery < 30_000) return;
    state.lastRendererRecovery = performance.now();
    state.pet.reload();
  });

  state.pet.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url !== 'about:blank' || frameName !== 'terpsi-control' || state.panel) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 960, height: 700, minWidth: 740, minHeight: 520, show: false,
        autoHideMenuBar: true, backgroundColor: '#e7dfd4', icon, title: desktopMenuLabels(state.locale, state).handbook,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: isDev },
      },
    };
  });
  state.pet.webContents.on('did-create-window', (win) => {
    state.panel = win;
    win.setMenu(null);
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('show', () => send('desktop:panel-visible', true));
    win.on('hide', () => send('desktop:panel-visible', false));
    win.on('minimize', () => send('desktop:panel-visible', false));
    win.on('restore', () => send('desktop:panel-visible', true));
    win.on('close', (event) => { if (!state.quitting) { event.preventDefault(); win.hide(); } });
    win.on('closed', () => { state.panel = null; state.pendingShowPanel = false; send('desktop:panel-visible', false); });
    if (state.pendingShowPanel) showPanelWindow();
  });

  registerMicrophonePermissions({
    webContents: state.pet.webContents,
    rendererUrl: state.rendererUrl,
    macMediaAccess: isMac ? systemPreferences : undefined,
  });

  // Register IPC handlers
  handle('ai:get-settings', () => publicSettings(state.settings));
  handle('ai:save-settings', (input) => {
    const next = normalizeSettings(input, state.settings, (k) => protectKey(safeStorage, k));
    saveJson(aiFile, next);
    state.settings = next;
    state.companion?.providerChanged();
    return publicSettings(state.settings);
  });
  handle('ai:fetch-models', (input) => ai.fetchModels(input, state.sessionAbort.signal));
  handle('ai:react', (body) => ai.react(body, state.sessionAbort.signal));
  handle('ai:special-greeting', (body) => ai.specialGreeting(body, state.sessionAbort.signal));
  handle('ai:analyze-habits', (body) => ai.analyzeHabits(body, state.sessionAbort.signal));
  handle('ai:commentary', (body) => ai.commentary(body, state.sessionAbort.signal));
  handle('ai:image', ({ prompt, context }) => state.companion.runChatAction(context, (signal) => ai.image(prompt, signal)));
  handle('ai:speech', (body) => ai.speech(body, state.sessionAbort.signal));

  const voiceAvailable = () => state.ready && state.awake && !state.concertWindow && !state.suspended && !state.exitTimer && !state.quitting;
  handle('ai:transcribe', async (body) => {
    if (!voiceAvailable() || typeof body?.id !== 'string' || !/^[\da-f-]{36}$/i.test(body.id)) {
      throw new Error('当前无法处理语音输入。');
    }
    state.transcription?.controller.abort();
    const request = { id: body.id, controller: new AbortController() };
    state.transcription = request;
    try { return await ai.transcribe(body, request.controller.signal); }
    finally { if (state.transcription === request) state.transcription = undefined; }
  });
  listen('ai:cancel-transcription', (id) => { if (state.transcription?.id === id) state.transcription.controller.abort(); });

  handle('ai:realtime', async (body) => {
    if (!voiceAvailable() || typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.id)) {
      throw new Error('当前无法开始实时语音。');
    }
    state.realtimeRequest?.controller.abort();
    const request = { id: body.id, controller: new AbortController() };
    state.realtimeRequest = request;
    try { return await ai.realtime(body, request.controller.signal); }
    finally { if (state.realtimeRequest === request) state.realtimeRequest = undefined; }
  });
  listen('ai:stop-realtime', (id) => { if (state.realtimeRequest?.id === id) state.realtimeRequest.controller.abort(); });

  state.companion = registerCompanionFeatures({
    userDir, ai, canChat: () => Boolean(state.settings.defaults.chat),
    handle, listen, send, owner: () => (state.panel?.isVisible() ? state.panel : state.pet), moveFile,
    getLocale: () => state.locale,
    iconPath: path.join(iconDirectory(), 'icon.svg'),
    icon: loadIcon('icon.png') ?? undefined,
  });

  handle('mcp:probe', (target) => probeMcp(target, {
    signal: state.sessionAbort.signal,
    authorizeStdio: state.companion.authorizeStdioMcp,
  }));
  handle('mcp:call-tool', (input) => state.companion.runChatAction(input?.chatContext, (signal) => callMcpTool(input, signal, {
    authorizeStdio: state.companion.authorizeStdioMcp,
  })));
  handle('skill:run', async (request) => {
    const id = request?.requestId;
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || state.skillRequests.has(id)) throw new Error('无效的技能请求。');
    const controller = new AbortController();
    state.skillRequests.set(id, controller);
    try { return await callCompanionSkill(request, controller.signal); }
    finally { state.skillRequests.delete(id); }
  });
  listen('skill:cancel', (id) => state.skillRequests.get(id)?.abort());

  state.wakeService = registerWakeService({
    directory: path.join(iconDirectory(), 'voice-wake'), handle, listen, send, available: voiceAvailable,
  });

  handle('avatar:list-custom', () => customAvatars.list());
  handle('avatar:save-custom', (payload) => customAvatars.save(payload));
  handle('avatar:read-custom', (id) => customAvatars.read(id));
  handle('avatar:set-quarter-turns', (input) => customAvatars.setQuarterTurns(input?.id, input?.quarterTurns));
  handle('avatar:remove-custom', (id) => customAvatars.remove(id));
  handle('desktop:info', () => ({
    chatShortcut: state.shortcutRegistered ? chatShortcut : null,
    version: app.getVersion(),
    platform: process.platform,
  }));
  handle('desktop:system-idle', () => powerMonitor.getSystemIdleTime());
  registerLoginItemSettings({ app, appId, handle });
  registerUpdates(userDir);
  handle('desktop:ready', () => {
    if (state.ready || state.exitTimer || state.quitting) return false;
    state.ready = true;
    state.updater?.start();
    if (state.awake) state.pet.showInactive();
    syncPetLayer();
    syncSystemAudio();
    publishEdgeState();
    cursorTick();
    const playEntrance = !state.entrancePlayed;
    state.entrancePlayed = true;
    return playEntrance;
  });

  listen('desktop:exit-finished', () => finishAnimatedQuit());
  listen('desktop:show-panel', showPanelWindow);
  listen('desktop:companion-name', (value) => {
    if (typeof value !== 'string') return;
    state.companionName = value.trim().slice(0, 32) || 'Terpsi';
    state.tray?.setToolTip(desktopMenuLabels(state.locale, state).tooltip);
    state.tray?.setContextMenu(openMenu());
  });
  listen('desktop:locale', (v) => { state.locale = normalizeLocale(v); state.tray?.setToolTip(desktopMenuLabels(state.locale, state).tooltip); state.tray?.setContextMenu(openMenu()); });
  listen('desktop:set-concert-mode', setConcertMode);
  listen('desktop:roam-enabled', (v) => { state.roamEnabled = v === true; if (!state.roamEnabled) stopRoaming(); });
  listen('desktop:always-on-top', (v) => { if (typeof v !== 'boolean') return; state.alwaysOnTop = v; syncPetLayer(); state.tray?.setContextMenu(openMenu()); });
  listen('desktop:menu', () => openMenu().popup({ window: state.pet }));
  listen('desktop:interactive', (value) => {
    if (typeof value === 'boolean' && !state.drag && !state.concertWindow) setInteractive(value);
  });
  listen('desktop:pet-layout', applyPetLayout);
  listen('desktop:drag-start', () => {
    if (!state.ready || !state.awake || !state.interactive || state.drag || state.concertWindow) return;
    stopRoaming();
    state.drag = { cursor: screen.getCursorScreenPoint(), window: state.pet.getBounds() };
  });
  listen('desktop:drag-end', (dropped) => {
    if (!state.drag || !state.pet || state.pet.isDestroyed()) return;
    if (dropped === true) moveDraggedPet(screen.getCursorScreenPoint());
    state.drag = null;
    applyPetLayout();
    if (dropped === true) {
      const bounds = state.pet.getBounds();
      const metrics = currentMetrics();
      send('desktop:drag-finished', computeEdgeState(bounds, state.petLayout, metrics, getDisplayWorkArea(screen, bounds, metrics)));
    }
  });
  listen('desktop:reset-position', () => {
    stopRoaming();
    movePet(defaultPosition(screen.getPrimaryDisplay(), state.petLayout));
    applyPetLayout();
  });
  listen('audio:system-enabled', (enabled) => {
    state.systemAudioEnabled = enabled === true;
    syncSystemAudio();
  });
  listen('desktop:awake', (value) => {
    if (typeof value !== 'boolean' || state.awake === value) return;
    state.awake = value;
    syncSystemAudio();
    if (state.awake) {
      state.pet.showInactive();
      syncPetLayer();
    } else {
      state.realtimeRequest?.controller.abort();
      state.transcription?.controller.abort();
      state.wakeService?.stop();
      setConcertMode(false);
      stopRoaming();
      state.drag = null;
      state.pet.hide();
      setInteractive(false);
      state.previousPoint = null;
      send('desktop:cursor', null);
    }
    state.tray?.setContextMenu(openMenu());
    cursorTick();
  });

  state.shortcutRegistered = globalShortcut.register(chatShortcut, toggleDesktopChat);
  state.tray = new Tray(trayIcon);
  state.tray.setToolTip(desktopMenuLabels(state.locale, state).tooltip);
  state.tray.setContextMenu(openMenu());
  state.tray.on('click', () => showControl('persona'));

  screen.on('display-added', fitConcertWindow);
  screen.on('display-removed', fitConcertWindow);
  screen.on('display-metrics-changed', () => { fitConcertWindow(); topmost.reassert(true); });
  powerMonitor.on('suspend', () => {
    state.suspended = true;
    stopRoaming();
    syncSystemAudio();
    state.wakeService?.dispose();
    abortAuxiliaryRequests();
    send('desktop:suspend');
  });
  powerMonitor.on('resume', () => {
    state.suspended = false;
    syncPetLayer();
    syncSystemAudio();
    state.companion?.resume();
    cursorTick();
    send('desktop:resume');
    state.updater?.resume();
  });

  if (isDev) await state.pet.loadURL(state.rendererUrl);
  else await state.pet.loadFile(rendererFile);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showControl('persona'));
  app.on('activate', () => showControl('persona'));
  app.on('before-quit', (event) => {
    state.updater?.dispose();
    state.updateDialog?.close();
    if (!state.quitting && state.ready && state.pet && !state.pet.isDestroyed() && !state.pet.webContents.isCrashed()) {
      event.preventDefault();
      if (!state.exitTimer) animateQuit();
      return;
    }
    state.quitting = true;
    abortAuxiliaryRequests();
    void closeAllMcpSessions();
    state.companion?.close();
    state.companion = undefined;
    state.systemAudio?.stop();
    state.wakeService?.dispose();
    topmost.dispose();
    clearTimeout(state.mouseTimer);
    savePosition();
    globalShortcut.unregisterAll();
    state.tray?.destroy();
    state.tray = null;
    void state.vite?.close();
  });
  app.whenReady().then(start).catch((error) => {
    if (state.quitting) return;
    console.error(error);
    app.exit(1);
  });
}
