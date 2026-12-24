import assert from 'node:assert/strict';
import test from 'node:test';
import { desktopMenuLabels } from './desktop-i18n.mjs';
import {
  buildUpdateDialogHtml,
  centerDialogBounds,
  resolveUpdateDialogAction,
  UPDATE_DIALOG_ACTIONS,
} from './update-dialog.mjs';

test('resolveUpdateDialogAction recognizes only the exact dialog actions', () => {
  assert.equal(resolveUpdateDialogAction(UPDATE_DIALOG_ACTIONS.install), 'install');
  assert.equal(resolveUpdateDialogAction(UPDATE_DIALOG_ACTIONS.later), 'later');
  assert.equal(resolveUpdateDialogAction(UPDATE_DIALOG_ACTIONS.notes), 'notes');
  assert.equal(resolveUpdateDialogAction('https://example.com/install'), null);
  assert.equal(resolveUpdateDialogAction(`${UPDATE_DIALOG_ACTIONS.install}?extra=1`), null);
});

test('centerDialogBounds centers inside parent and clamps to work area', () => {
  const workArea = { x: 0, y: 0, width: 1280, height: 720 };
  const centered = centerDialogBounds(496, 332, undefined, workArea);
  assert.deepEqual(centered, { x: 392, y: 194, width: 496, height: 332 });

  const clamped = centerDialogBounds(496, 332, { x: 1100, y: -120, width: 300, height: 200 }, workArea);
  assert.deepEqual(clamped, { x: 784, y: 0, width: 496, height: 332 });
});

test('buildUpdateDialogHtml renders escaped, script-free localized dialogs', () => {
  for (const locale of ['en', 'zh-CN', 'ja']) {
    const labels = desktopMenuLabels(locale, { companionName: 'Terpsi' });
    const html = buildUpdateDialogHtml({
      locale,
      currentVersion: '0.1.3',
      nextVersion: '0.1.4',
      iconDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      labels,
    });
    assert.ok(html.includes('v0.1.3'));
    assert.ok(html.includes('v0.1.4'));
    assert.ok(html.includes('role="dialog"'));
    assert.ok(html.includes(UPDATE_DIALOG_ACTIONS.install));
    assert.ok(html.includes(UPDATE_DIALOG_ACTIONS.later));
    assert.ok(html.includes(UPDATE_DIALOG_ACTIONS.notes));
    assert.ok(!html.includes('<script'));
  }

  const escaped = buildUpdateDialogHtml({
    locale: 'en',
    currentVersion: '<0.1.3>',
    nextVersion: '0.1.4" onclick="x',
    iconDataUrl: null,
    labels: desktopMenuLabels('en', { companionName: 'Terpsi' }),
    showReleaseNotes: false,
  });
  assert.ok(!escaped.includes('<0.1.3>'));
  assert.ok(escaped.includes('&lt;0.1.3&gt;'));
  assert.ok(!escaped.includes('onclick="x'));
  assert.ok(!escaped.includes(UPDATE_DIALOG_ACTIONS.notes));
});
