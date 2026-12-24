/**
 * GlassDialog — Shared warm parchment liquid-glass confirmation dialog for Electron main process.
 *
 * CALLING SPEC:
 *   GLASS_DIALOG_ACTIONS: { confirm: string, cancel: string, link: string }
 *   resolveGlassDialogAction(url: string) -> 'confirm' | 'cancel' | 'link' | null
 *   centerDialogBounds(width, height, parentBounds, workArea) -> { x, y, width, height }
 *   buildGlassDialogHtml(options) -> string
 *   openGlassDialog({
 *     BrowserWindow, screen, parent?, anchorBounds?, iconPath?, icon?,
 *     locale, width?, height?, tone?, badge, title, detail,
 *     versionChange?, codeBlock?, statusNote?, linkLabel?,
 *     confirmLabel, cancelLabel, closeLabel, confirmIcon?, onOpenLink?,
 *   }) -> { promise: Promise<boolean>, focus: () => void, close: () => void }
 *
 *   Side effects: openGlassDialog opens a sandboxed, script-free BrowserWindow.
 */
import { existsSync, readFileSync } from 'node:fs';
import { normalizeLocale } from './desktop-i18n.mjs';

export const GLASS_DIALOG_WIDTH = 496;
export const GLASS_DIALOG_HEIGHT = 332;

export const GLASS_DIALOG_ACTIONS = Object.freeze({
  confirm: 'https://terpsi-dialog.invalid/confirm',
  cancel: 'https://terpsi-dialog.invalid/cancel',
  link: 'https://terpsi-dialog.invalid/link',
});

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function loadIconDataUrl(iconPath) {
  if (!iconPath || !existsSync(iconPath)) return null;
  try {
    return `data:image/svg+xml;base64,${readFileSync(iconPath).toString('base64')}`;
  } catch {
    return null;
  }
}

export function resolveGlassDialogAction(url) {
  if (url === GLASS_DIALOG_ACTIONS.confirm) return 'confirm';
  if (url === GLASS_DIALOG_ACTIONS.cancel) return 'cancel';
  if (url === GLASS_DIALOG_ACTIONS.link) return 'link';
  return null;
}

export function centerDialogBounds(width, height, parentBounds, workArea) {
  const baseX = parentBounds
    ? parentBounds.x + (parentBounds.width - width) / 2
    : workArea.x + (workArea.width - width) / 2;
  const baseY = parentBounds
    ? parentBounds.y + (parentBounds.height - height) / 2
    : workArea.y + (workArea.height - height) / 2;
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - width);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - height);
  return {
    x: Math.round(Math.min(maxX, Math.max(workArea.x, baseX))),
    y: Math.round(Math.min(maxY, Math.max(workArea.y, baseY))),
    width,
    height,
  };
}

export function buildGlassDialogHtml({
  locale,
  tone = 'info',
  badge,
  title,
  detail,
  versionChange,
  codeBlock,
  statusNote,
  linkLabel,
  confirmLabel,
  cancelLabel,
  closeLabel,
  confirmIcon = 'refresh',
  iconDataUrl,
}) {
  const loc = normalizeLocale(locale);
  const isWarning = tone === 'warning';
  const iconHtml = iconDataUrl
    ? `<img class="app-icon" src="${escapeHtml(iconDataUrl)}" alt="" width="52" height="52" />`
    : `<div class="app-icon app-icon-fallback" aria-hidden="true">${isWarning ? '!' : '&#10022;'}</div>`;

  const versionStripHtml = versionChange ? `
    <div class="version-strip">
      <span class="version-pair">
        <span class="ver-old">${escapeHtml(versionChange.from)}</span>
        <span class="ver-arrow" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 8h10M9 4l4 4-4 4" />
          </svg>
        </span>
        <span class="ver-new">${escapeHtml(versionChange.to)}</span>
      </span>
      ${linkLabel ? `<a class="notes-link no-drag" href="${GLASS_DIALOG_ACTIONS.link}">${escapeHtml(linkLabel)}<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5h5v5M9.5 2.5l-6 6"/></svg></a>` : ''}
    </div>` : '';

  const codeHtml = codeBlock ? `<pre class="code-box"><code>${escapeHtml(codeBlock)}</code></pre>` : '';

  const statusHtml = statusNote ? `
    <div class="status-line ${statusNote.tone === 'caution' ? 'is-caution' : 'is-verified'}">
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        ${statusNote.tone === 'caution'
    ? '<path d="M8 2.2l6.2 11.2H1.8L8 2.2z" /><path d="M8 6.4v3.2M8 11.7h.01" />'
    : '<path d="M8 1.6l5.2 2.1v4c0 3.3-2.2 5.9-5.2 6.8-3-.9-5.2-3.5-5.2-6.8v-4L8 1.6z" /><path d="M5.6 8.2l1.6 1.6 3.3-3.4" />'}
      </svg>
      <span>${escapeHtml(statusNote.text)}</span>
    </div>` : '';

  const confirmSvg = confirmIcon === 'shield'
    ? '<path d="M8 1.6l5.2 2.1v4c0 3.3-2.2 5.9-5.2 6.8-3-.9-5.2-3.5-5.2-6.8v-4L8 1.6z" /><path d="M5.6 8.2l1.6 1.6 3.3-3.4" />'
    : '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" /><path d="M13.5 3v3.2h-3.2" />';

  return `<!doctype html>
<html lang="${escapeHtml(loc)}">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none';" />
<title>Terpsi</title>
<style>
  :root {
    color-scheme: light;
    --text: #29241f;
    --muted: #5a5046;
    --accent: #865d35;
    --accent-deep: #634326;
    --line: rgb(78 62 49 / 20%);
    --hover-line: rgb(125 92 58 / 50%);
    --rim: inset 0 1px 0 rgb(255 255 255 / 94%), inset 1px 0 0 rgb(255 255 255 / 38%), inset 0 -1px 2px rgb(255 255 255 / 45%);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", sans-serif;
    color: var(--text);
    -webkit-font-smoothing: antialiased;
    user-select: none;
  }
  .shell {
    width: 100%;
    height: 100%;
    padding: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .card {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 22px 24px 20px;
    border-radius: 24px;
    border: 1px solid var(--line);
    background:
      radial-gradient(ellipse at 8% 0%, #fffdf8 0%, transparent 56%),
      radial-gradient(ellipse at 94% 10%, #dec7ad 0%, transparent 52%),
      radial-gradient(ellipse at 12% 96%, #d8cfc6 0%, transparent 55%),
      linear-gradient(142deg, #f9f5ee 0%, #efe7dc 58%, #e4d8ca 100%);
    box-shadow:
      var(--rim),
      0 18px 34px -18px rgb(54 41 30 / 42%),
      0 6px 14px -6px rgb(54 41 30 / 22%);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    animation: card-in 180ms cubic-bezier(0.2, 0.8, 0.25, 1) both;
  }
  @keyframes card-in {
    from { opacity: 0; transform: translateY(6px) scale(0.975); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .card { animation: none; }
  }
  .drag-bar {
    -webkit-app-region: drag;
    display: flex;
    align-items: flex-start;
    gap: 14px;
  }
  .no-drag {
    -webkit-app-region: no-drag;
  }
  .app-icon {
    width: 52px;
    height: 52px;
    border-radius: 14px;
    flex-shrink: 0;
    box-shadow: 0 6px 14px -6px rgb(23 31 46 / 52%), 0 0 0 1px rgb(255 255 255 / 65%);
  }
  .app-icon-fallback {
    display: grid;
    place-items: center;
    background: linear-gradient(145deg, #28344c, #111722);
    color: #f2cd82;
    font-size: 24px;
    font-weight: 700;
  }
  .head-copy {
    min-width: 0;
    flex: 1;
    padding-top: 1px;
  }
  .badge-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 5px;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid #d5c1a3;
    background: linear-gradient(160deg, #fffcf3, #eedcb9);
    color: var(--accent-deep);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.4;
  }
  .badge.is-warning {
    border-color: #dfbe9a;
    background: linear-gradient(160deg, #fffaf3, #f6e1c8);
    color: #8b4513;
  }
  .badge-dot {
    width: 5.5px;
    height: 5.5px;
    border-radius: 999px;
    background: #c98826;
  }
  .badge.is-warning .badge-dot {
    background: #c45d1e;
  }
  h1 {
    margin: 0;
    font-size: 17px;
    line-height: 1.3;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text);
  }
  .close-btn {
    width: 28px;
    height: 28px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--muted);
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin: -4px -6px 0 0;
    transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
  }
  .close-btn:hover {
    background: rgb(255 255 255 / 66%);
    border-color: var(--line);
    color: var(--text);
  }
  .body {
    margin: 14px 0 0;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .version-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 12px;
    border-radius: 14px;
    border: 1px solid var(--line);
    background: linear-gradient(160deg, rgb(255 255 255 / 72%), rgb(243 236 226 / 64%));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 88%);
  }
  .version-pair {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .ver-old { color: var(--muted); }
  .ver-arrow { color: #9e886f; display: inline-flex; align-items: center; }
  .ver-new {
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid #c9a675;
    background: linear-gradient(156deg, #fffaef, #e8d3b2);
    color: var(--accent-deep);
    font-weight: 700;
  }
  .notes-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
    padding: 2px 4px;
    border-radius: 6px;
    transition: opacity 140ms ease, background-color 140ms ease;
  }
  .notes-link:hover { background: rgb(255 255 255 / 62%); }
  .code-box {
    margin: 0;
    padding: 9px 11px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: linear-gradient(178deg, rgb(218 214 209 / 45%), rgb(255 254 251 / 86%) 85%);
    box-shadow: inset 0 1px 3px rgb(51 42 32 / 10%);
    color: var(--text);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px;
    line-height: 1.48;
    max-height: 76px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-all;
    user-select: text;
  }
  .detail {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.56;
    color: var(--muted);
  }
  .status-line {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 600;
  }
  .status-line.is-verified { color: #1f6b41; }
  .status-line.is-caution { color: #8b4513; }
  .actions {
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid rgb(77 59 44 / 13%);
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    padding: 0 16px;
    border-radius: 999px;
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1;
    text-decoration: none;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease, box-shadow 140ms ease;
  }
  .btn:active { transform: translateY(1px); }
  .btn-secondary {
    border: 1px solid var(--line);
    background: linear-gradient(165deg, #ffffffea, #f3ece2b5);
    color: var(--text);
    box-shadow: var(--rim), 0 2px 5px rgb(57 42 29 / 10%);
  }
  .btn-secondary:hover {
    border-color: var(--hover-line);
    background: linear-gradient(156deg, #fffefa, #f4e8d9ed);
  }
  .btn-primary {
    border: 1px solid #704b30;
    background: linear-gradient(159deg, #8c613c, #6b472c 85%);
    color: #fff;
    box-shadow: inset 0 1px rgb(255 255 255 / 38%), 0 3px 8px rgb(76 51 31 / 28%);
  }
  .btn-primary:hover {
    background: linear-gradient(159deg, #805534, #5a3923 85%);
  }
  :is(a):focus-visible {
    outline: 2px solid rgb(134 93 53 / 46%);
    outline-offset: 2px;
  }
</style>
</head>
<body>
  <div class="shell">
    <main class="card" role="dialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-desc">
      <div>
        <div class="drag-bar">
          ${iconHtml}
          <div class="head-copy">
            <div class="badge-row">
              <span class="badge${isWarning ? ' is-warning' : ''}"><span class="badge-dot" aria-hidden="true"></span>${escapeHtml(badge)}</span>
            </div>
            <h1 id="dialog-title">${escapeHtml(title)}</h1>
          </div>
          <a class="close-btn no-drag" href="${GLASS_DIALOG_ACTIONS.cancel}" aria-label="${escapeHtml(closeLabel)}">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <path d="M3 3l8 8M11 3l-8 8" />
            </svg>
          </a>
        </div>

        <div class="body">
          ${versionStripHtml}
          <p id="dialog-desc" class="detail">${escapeHtml(detail)}</p>
          ${codeHtml}
          ${statusHtml}
        </div>
      </div>

      <div class="actions">
        <a class="btn btn-secondary no-drag" href="${GLASS_DIALOG_ACTIONS.cancel}" autofocus>${escapeHtml(cancelLabel)}</a>
        <a class="btn btn-primary no-drag" href="${GLASS_DIALOG_ACTIONS.confirm}">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            ${confirmSvg}
          </svg>
          <span>${escapeHtml(confirmLabel)}</span>
        </a>
      </div>
    </main>
  </div>
</body>
</html>`;
}

export function openGlassDialog({
  BrowserWindow,
  screen,
  parent,
  anchorBounds,
  iconPath,
  icon,
  locale,
  width = GLASS_DIALOG_WIDTH,
  height = GLASS_DIALOG_HEIGHT,
  tone = 'info',
  badge,
  title,
  detail,
  versionChange,
  codeBlock,
  statusNote,
  linkLabel,
  confirmLabel,
  cancelLabel,
  closeLabel,
  confirmIcon = 'refresh',
  onOpenLink,
}) {
  const activeParent = parent && !parent.isDestroyed() && parent.isVisible() ? parent : undefined;
  const parentBounds = activeParent?.getBounds();
  const refBounds = parentBounds ?? anchorBounds;
  const display = refBounds ? screen.getDisplayMatching(refBounds) : screen.getPrimaryDisplay();
  const bounds = centerDialogBounds(width, height, parentBounds, display.workArea);
  const iconDataUrl = loadIconDataUrl(iconPath);

  const win = new BrowserWindow({
    ...bounds,
    icon,
    title: 'Terpsi',
    parent: activeParent,
    modal: Boolean(activeParent),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: Boolean(activeParent),
    alwaysOnTop: !activeParent,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
    },
  });

  win.setMenu(null);

  let settled = false;
  let resolvePromise;
  const promise = new Promise((resolve) => {
    resolvePromise = resolve;
  });

  function settle(accepted) {
    if (settled) return;
    settled = true;
    if (!win.isDestroyed()) win.destroy();
    resolvePromise(Boolean(accepted));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (resolveGlassDialogAction(url) === 'link') onOpenLink?.();
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    const action = resolveGlassDialogAction(url);
    if (action === 'confirm') settle(true);
    else if (action === 'cancel') settle(false);
    else if (action === 'link') onOpenLink?.();
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      settle(false);
    }
  });
  win.webContents.on('render-process-gone', () => settle(false));
  win.on('closed', () => settle(false));
  win.once('ready-to-show', () => {
    if (settled || win.isDestroyed()) return;
    win.show();
    win.focus();
  });

  const html = buildGlassDialogHtml({
    locale,
    tone,
    badge,
    title,
    detail,
    versionChange,
    codeBlock,
    statusNote,
    linkLabel: onOpenLink ? linkLabel : undefined,
    confirmLabel,
    cancelLabel,
    closeLabel,
    confirmIcon,
    iconDataUrl,
  });
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => settle(false));

  return {
    promise,
    focus() {
      if (!settled && !win.isDestroyed()) {
        if (!win.isVisible()) win.show();
        win.focus();
      }
    },
    close() {
      settle(false);
    },
  };
}
