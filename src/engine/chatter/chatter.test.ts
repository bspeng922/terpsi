import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHATTER_CATEGORIES,
  PERSONA_PRESETS,
  buildPersonaSystemPrompt,
  countPersonaChatterLines,
  getChatterLines,
  pickChatterLine,
} from './index';
import { getAppLocale, setAppLocale } from '../../i18n';

test('every personality has at least 1000 distinct pre-prepared lines', () => {
  for (const preset of PERSONA_PRESETS) {
    const count = countPersonaChatterLines(preset.id);
    assert.ok(
      count >= 1000,
      `Expected persona "${preset.id}" to have >= 1000 unique lines, got ${count}`,
    );
    for (const category of CHATTER_CATEGORIES) {
      const lines = getChatterLines(preset.id, category);
      assert.ok(lines.length >= 100, `Expected ${preset.id}.${category} to have >= 100 lines`);
      for (const line of lines) {
        assert.ok(line.trim().length > 0);
        assert.equal(line.includes('undefined'), false);
        assert.equal(line.includes('null'), false);
      }
    }
  }
});

test('pickChatterLine replaces petName and avoids consecutive repeats', () => {
  const seen = new Set<string>();
  let previous = '';
  for (let i = 0; i < 40; i++) {
    const line = pickChatterLine('tsundere', 'edge', '星野');
    assert.notEqual(line, previous, 'Should not repeat the exact previous line consecutively');
    assert.equal(line.includes('{name}'), false, 'Placeholder {name} must be interpolated');
    previous = line;
    seen.add(line);
  }
  assert.ok(seen.size >= 35, `Expected high diversity across 40 picks, got ${seen.size}`);
});

test('buildPersonaSystemPrompt embeds custom petName and SOUL description', () => {
  const prompt = buildPersonaSystemPrompt('muse', '星野', '## 核心性格\n喜欢半夜陪着敲代码');
  assert.ok(prompt.includes('星野'));
  assert.ok(prompt.includes('喜欢半夜陪着敲代码'));
});

test('pickChatterLine adapts to active en and ja locales without CJK leakage in English', () => {
  const prev = getAppLocale();
  try {
    setAppLocale('en');
    const enLine = pickChatterLine('muse', 'pat_head', 'Terpsi');
    assert.ok(/[a-zA-Z]/.test(enLine));
    assert.equal(/[\u4e00-\u9fff]/.test(enLine), false);

    setAppLocale('ja');
    const jaLine = pickChatterLine('muse', 'pat_head', 'Terpsi');
    assert.ok(/[\u3040-\u30ff]/.test(jaLine));
  } finally {
    setAppLocale(prev);
  }
});
