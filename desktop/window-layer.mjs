/**
 * WindowLayer — Deterministic Electron pet window Z-order management (`alwaysOnTop`
 * high-priority topmost vs desktop-level non-intrusive mode) with Win32 topmost keep-alive.
 *
 * CALLING SPEC:
 *   applyPetWindowLayer(win, { alwaysOnTop, concertMode, platform }) -> void
 *   createTopmostKeepAlive(getWin, shouldKeepOnTop, platform) -> { sync(), reassert(), dispose() }
 *   Side effects: Calls Electron BrowserWindow.setAlwaysOnTop / setVisibleOnAllWorkspaces / moveTop.
 */

const KEEPALIVE_INTERVAL_MS = 12000;
const REASSERT_MIN_GAP_MS = 120;

export function applyPetWindowLayer(win, { alwaysOnTop, concertMode = false, platform = process.platform }) {
  if (!win || win.isDestroyed?.()) return;
  if (concertMode) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop?.();
    return;
  }
  if (alwaysOnTop) {
    if (platform === 'win32') {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop?.();
    } else if (platform === 'darwin') {
      win.setAlwaysOnTop(true, 'floating');
      win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
    } else {
      win.setAlwaysOnTop(true);
    }
    return;
  }
  win.setAlwaysOnTop(false);
  if (platform === 'darwin') {
    win.setVisibleOnAllWorkspaces?.(false);
  }
}

export function createTopmostKeepAlive(getWin, shouldKeepOnTop, platform = process.platform) {
  let timer = null;
  let lastReassert = 0;

  function reassert(force = false) {
    if (!shouldKeepOnTop()) return;
    const win = getWin();
    if (!win || win.isDestroyed?.() || !win.isVisible?.()) return;
    const now = Date.now();
    if (!force && now - lastReassert < REASSERT_MIN_GAP_MS) return;
    lastReassert = now;
    applyPetWindowLayer(win, { alwaysOnTop: true, concertMode: false, platform });
  }

  function sync() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (platform === 'win32' && shouldKeepOnTop()) {
      timer = setInterval(() => reassert(false), KEEPALIVE_INTERVAL_MS);
      timer.unref?.();
    }
  }

  function dispose() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { sync, reassert, dispose };
}
