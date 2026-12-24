/**
 * UiContracts — Shift-left regression checks for Terpsi UI consistency, custom dialogs,
 * custom dropdowns, button wrapping guards, dialog security, and trilingual i18n parity.
 *
 * CALLING SPEC:
 *   Run via `node --test tools/ui-contracts.test.mjs` or `npm test`.
 *   Side effects: Read-only inspection of repository source files.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_LOCALES, desktopMenuLabels } from '../desktop/desktop-i18n.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CJK_RE = /[\u4e00-\u9fff]/;

function walk(dir, extensions) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) {
      results.push(...walk(full, extensions));
    } else if (extensions.some((ext) => entry.endsWith(ext)) && !/\.test\./.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

function rel(file) {
  return path.relative(ROOT, file).replaceAll('\\', '/');
}

test('no native OS confirmation/alert dialogs remain in production source', () => {
  const files = [
    ...walk(path.join(ROOT, 'desktop'), ['.mjs', '.cjs']),
    ...walk(path.join(ROOT, 'src'), ['.ts', '.tsx']),
  ];
  const banned = /\bdialog\.(showMessageBox|showMessageBoxSync|showErrorBox)\s*\(|\bwindow\.(alert|confirm|prompt)\s*\(/;
  const violations = [];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const match = content.match(banned);
    if (match) violations.push(`${rel(file)}: ${match[0]}`);
  }
  assert.deepEqual(
    violations,
    [],
    `Use desktop/glass-dialog.mjs (main process) or inline glass controls (renderer) instead of native dialogs:\n${violations.join('\n')}`,
  );
});

test('no native <select> or OS date/time inputs appear in renderer components', () => {
  const files = walk(path.join(ROOT, 'src'), ['.ts', '.tsx']);
  const nativeSelect = /<select\b/;
  const nativeDate = /type\s*=\s*["'](date|datetime-local|month|time|week)["']/;
  const violations = [];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    if (nativeSelect.test(content)) violations.push(`${rel(file)}: native <select>`);
    const dateMatch = content.match(nativeDate);
    if (dateMatch) violations.push(`${rel(file)}: native input ${dateMatch[0]}`);
  }
  assert.deepEqual(
    violations,
    [],
    `Use StyledSelect / ModelPicker / LocaleMenu instead of native controls:\n${violations.join('\n')}`,
  );
});

test('all custom dropdown components share glass refraction, ownerDocument, and popover tokens', () => {
  const dropdowns = [
    'src/components/settings/StyledSelect.tsx',
    'src/components/settings/ModelPicker.tsx',
    'src/components/LocaleMenu.tsx',
  ];
  for (const file of dropdowns) {
    const content = readFileSync(path.join(ROOT, file), 'utf8');
    assert.ok(content.includes('<GlassRefraction'), `${file} must render <GlassRefraction />`);
    assert.ok(content.includes('ownerDocument'), `${file} must attach listeners to ownerDocument for portal safety`);
    assert.ok(content.includes('Escape'), `${file} must close on Escape`);
  }

  const glassCss = readFileSync(path.join(ROOT, 'src/styles/liquid-glass.css'), 'utf8');
  for (const token of ['--glass-popup', '--glass-control', '--glass-selected', '--glass-primary', '--glass-line-strong', '--glass-float-shadow']) {
    assert.ok(glassCss.includes(token), `liquid-glass.css missing shared token ${token}`);
  }
  assert.ok(glassCss.includes('.locale-menu-popover'), 'liquid-glass.css must style .locale-menu-popover');
  assert.ok(glassCss.includes('.styled-select-menu'), 'liquid-glass.css must style .styled-select-menu');

  const settingsCss = readFileSync(path.join(ROOT, 'src/styles/settings.css'), 'utf8');
  const optionBlock = settingsCss.match(/\.styled-select-option\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(optionBlock.includes('border: 0'), '.styled-select-option must explicitly reset border');
  assert.ok(optionBlock.includes('background: transparent'), '.styled-select-option must explicitly reset background');
  const activeOptionBlock = settingsCss.match(/\.styled-select-option\.is-active\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(activeOptionBlock.includes('font-weight: 600'), '.styled-select-option.is-active should match .locale-menu-option.is-active weight');
});

test('choreography motion dropdown remains searchable', () => {
  const dance = readFileSync(path.join(ROOT, 'src/components/DanceLibrary.tsx'), 'utf8');
  const match = dance.match(/step\.motionId[\s\S]{0,220}/);
  assert.ok(match && /\bsearchable\b/.test(match[0]), 'DanceLibrary motion <StyledSelect> must keep searchable enabled');
});

test('shared action buttons prevent label wrapping across locales', () => {
  const panelCss = readFileSync(path.join(ROOT, 'src/styles/panel.css'), 'utf8');
  const btnBlock = panelCss.match(/\.desktop-secondary,\s*\.desktop-primary,\s*\.desktop-danger\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(btnBlock.includes('white-space: nowrap'), 'shared desktop buttons must keep white-space: nowrap');
  assert.ok(btnBlock.includes('flex-shrink: 0'), 'shared desktop buttons must keep flex-shrink: 0');

  const localeCss = readFileSync(path.join(ROOT, 'src/styles/locale-menu.css'), 'utf8');
  assert.ok(/\.locale-menu-label\s*\{[^}]*white-space:\s*nowrap/.test(localeCss), '.locale-menu-label must keep white-space: nowrap');
});

test('shared glass dialog enforces strict CSP, sandboxing, and adoption by all confirmation flows', () => {
  const glassDialog = readFileSync(path.join(ROOT, 'desktop/glass-dialog.mjs'), 'utf8');
  assert.ok(glassDialog.includes("default-src 'none'"), 'glass-dialog must use strict CSP');
  assert.ok(glassDialog.includes('sandbox: true'), 'glass-dialog must enable sandbox');
  assert.ok(glassDialog.includes('contextIsolation: true'), 'glass-dialog must enable contextIsolation');
  assert.ok(glassDialog.includes('nodeIntegration: false'), 'glass-dialog must disable nodeIntegration');
  assert.ok(glassDialog.includes('will-navigate'), 'glass-dialog must intercept navigation');
  assert.ok(glassDialog.includes("setWindowOpenHandler"), 'glass-dialog must deny popup windows');
  assert.ok(glassDialog.includes("'Escape'"), 'glass-dialog must support Escape dismissal');
  assert.ok(!glassDialog.includes('<script'), 'glass-dialog must remain script-free');

  const updateDialog = readFileSync(path.join(ROOT, 'desktop/update-dialog.mjs'), 'utf8');
  assert.ok(updateDialog.includes('./glass-dialog.mjs'), 'update-dialog must delegate to glass-dialog.mjs');
  const companionIpc = readFileSync(path.join(ROOT, 'desktop/companion-ipc.mjs'), 'utf8');
  assert.ok(companionIpc.includes('./glass-dialog.mjs'), 'companion-ipc must delegate confirmations to glass-dialog.mjs');
});

test('desktopMenuLabels keeps full key parity across all locales', () => {
  const baseline = desktopMenuLabels('en', { companionName: 'Terpsi', awake: true });
  const expectedKeys = Object.keys(baseline).sort();
  for (const locale of APP_LOCALES) {
    const labels = desktopMenuLabels(locale, { companionName: 'Terpsi', awake: true });
    assert.deepEqual(Object.keys(labels).sort(), expectedKeys, `Locale ${locale} keys mismatch`);
    for (const key of expectedKeys) {
      const value = labels[key];
      if (typeof value === 'function') {
        assert.ok(value('1.2.3').trim().length > 0, `Locale ${locale}.${key}() returned empty string`);
      } else {
        assert.ok(typeof value === 'string' && value.trim().length > 0, `Locale ${locale}.${key} is empty`);
      }
    }
  }
});

test('dialog, dropdown, and about UI modules contain no hardcoded CJK text', () => {
  const guardedFiles = [
    'desktop/glass-dialog.mjs',
    'desktop/update-dialog.mjs',
    'src/components/settings/AboutSection.tsx',
    'src/components/settings/StyledSelect.tsx',
    'src/components/settings/ModelPicker.tsx',
    'src/components/LocaleMenu.tsx',
  ];
  const violations = [];
  for (const file of guardedFiles) {
    const lines = readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (CJK_RE.test(line)) violations.push(`${file}:${idx + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(
    violations,
    [],
    `Route user-facing text through desktopMenuLabels() or useI18n().t():\n${violations.join('\n')}`,
  );
});
