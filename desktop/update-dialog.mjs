/**
 * UpdateDialog — Thin wrapper presenting Terpsi's update confirmation via GlassDialog.
 *
 * CALLING SPEC:
 *   UPDATE_DIALOG_WIDTH, UPDATE_DIALOG_HEIGHT, UPDATE_DIALOG_ACTIONS
 *   resolveUpdateDialogAction(url: string) -> 'install' | 'later' | 'notes' | null
 *   centerDialogBounds(width, height, parentBounds, workArea) -> { x, y, width, height }
 *   buildUpdateDialogHtml({ locale, currentVersion, nextVersion, iconDataUrl, labels, showReleaseNotes }) -> string
 *   openUpdateDialog({
 *     BrowserWindow, screen, parent?, anchorBounds?, iconPath?, icon?,
 *     locale, currentVersion, nextVersion, labels, onOpenNotes?,
 *   }) -> { promise: Promise<boolean>, focus: () => void, close: () => void }
 *
 *   Side effects: openUpdateDialog opens a sandboxed, script-free BrowserWindow.
 */
import {
  buildGlassDialogHtml,
  centerDialogBounds,
  GLASS_DIALOG_ACTIONS,
  GLASS_DIALOG_HEIGHT,
  GLASS_DIALOG_WIDTH,
  openGlassDialog,
  resolveGlassDialogAction,
} from './glass-dialog.mjs';

export const UPDATE_DIALOG_WIDTH = GLASS_DIALOG_WIDTH;
export const UPDATE_DIALOG_HEIGHT = GLASS_DIALOG_HEIGHT;
export const UPDATE_DIALOG_ACTIONS = Object.freeze({
  install: GLASS_DIALOG_ACTIONS.confirm,
  later: GLASS_DIALOG_ACTIONS.cancel,
  notes: GLASS_DIALOG_ACTIONS.link,
});

export { centerDialogBounds };

function formatVersionTag(version) {
  const clean = String(version ?? '').trim();
  if (!clean) return '';
  return clean.startsWith('v') ? clean : `v${clean}`;
}

export function resolveUpdateDialogAction(url) {
  const action = resolveGlassDialogAction(url);
  if (action === 'confirm') return 'install';
  if (action === 'cancel') return 'later';
  if (action === 'link') return 'notes';
  return null;
}

export function buildUpdateDialogHtml({
  locale,
  currentVersion,
  nextVersion,
  iconDataUrl,
  labels,
  showReleaseNotes = true,
}) {
  const currentTag = formatVersionTag(currentVersion);
  const nextTag = formatVersionTag(nextVersion);
  return buildGlassDialogHtml({
    locale,
    tone: 'info',
    badge: labels.updateBadge,
    title: labels.updateReady(nextTag || nextVersion),
    detail: labels.updateDetail(currentTag || currentVersion),
    versionChange: { from: currentTag, to: nextTag },
    statusNote: { text: labels.updateVerified, tone: 'verified' },
    linkLabel: showReleaseNotes ? labels.updateNotes : undefined,
    confirmLabel: labels.installUpdate,
    cancelLabel: labels.later,
    closeLabel: labels.close,
    confirmIcon: 'refresh',
    iconDataUrl,
  });
}

export function openUpdateDialog({
  BrowserWindow,
  screen,
  parent,
  anchorBounds,
  iconPath,
  icon,
  locale,
  currentVersion,
  nextVersion,
  labels,
  onOpenNotes,
}) {
  const currentTag = formatVersionTag(currentVersion);
  const nextTag = formatVersionTag(nextVersion);
  return openGlassDialog({
    BrowserWindow,
    screen,
    parent,
    anchorBounds,
    iconPath,
    icon,
    locale,
    width: UPDATE_DIALOG_WIDTH,
    height: UPDATE_DIALOG_HEIGHT,
    tone: 'info',
    badge: labels.updateBadge,
    title: labels.updateReady(nextTag || nextVersion),
    detail: labels.updateDetail(currentTag || currentVersion),
    versionChange: { from: currentTag, to: nextTag },
    statusNote: { text: labels.updateVerified, tone: 'verified' },
    linkLabel: labels.updateNotes,
    confirmLabel: labels.installUpdate,
    cancelLabel: labels.later,
    closeLabel: labels.close,
    confirmIcon: 'refresh',
    onOpenLink: onOpenNotes,
  });
}
