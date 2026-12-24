import test from 'node:test';
import { BASE_STAGE_HEIGHT, BUBBLE_BAND, CHAT_BAND, fitPetScale } from '../../desktop/pet-layout.mjs';
import { applyPetWindowLayer, createTopmostKeepAlive } from '../../desktop/window-layer.mjs';
import { layoutMetrics } from '../../desktop/window-geometry.mjs';
import { desktopMenuLabels, detectSystemLocale as detectDesktopLocale } from '../../desktop/desktop-i18n.mjs';
import assert from 'node:assert/strict';
import {
  detectSystemLocale,
  getAiLanguageDirective,
  localizeActionLabel,
  localizeBackdrop,
  localizeBuiltinMotion,
  localizePersona,
  translateText,
} from '../i18n';
import { BACKDROPS } from '../scene/backdrops';
import { BUILTIN_MOTION_CLIPS } from '../scene/builtInMotions';
import { PRESET_ACTIONS } from '../scene/presetActions';
import { PERSONA_PRESETS } from '../engine/chatter/personas';
import { getActiveMcpTools } from '../engine/mcpManager';
import { applyCompanionSettings } from '../engine/companionSettings';
import { renderSoulTemplate } from '../engine/chatter/personas';
import { parseSkillPackage } from '../engine/skills';
import {
  DEFAULT_PREFERENCES,
  MAX_PET_SCALE,
  MIN_PET_SCALE,
  PREFERENCES_STORAGE_KEY,
  clampPetScale,
  loadPreferences,
  migrateLegacyPreferences,
  sanitizePreferences,
  savePreferences,
  type Preferences,
} from './preferences';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    dump: () => Object.fromEntries(values),
  };
}

test('missing storage yields complete defaults', () => {
  const loaded = loadPreferences(memoryStorage());
  assert.equal(loaded.version, 2);
  assert.equal(loaded.avatarId, 'lacrimosa');
  assert.equal(loaded.roamEnabled, false);
  assert.equal(loaded.lastTab, 'persona');
  assert.equal(loaded.mcpServers.length, DEFAULT_PREFERENCES.mcpServers.length);
});

test('legacy keys are migrated field by field, including the raw pet scale string', () => {
  const storage = memoryStorage({
    terpsi_avatar_v1: JSON.stringify('nova'),
    terpsi_lighting_v1: JSON.stringify('midnight-stage'),
    terpsi_persona_v1: JSON.stringify('tsundere'),
    terpsi_pet_scale_v1: '1.27',
    terpsi_visualizer_v1: JSON.stringify(false),
    terpsi_tool_confirmation_v1: JSON.stringify(false),
    terpsi_system_audio_v1: JSON.stringify(false),
    terpsi_reminders_v1: JSON.stringify([{ id: 'r1', title: '喝水', createdAt: 1, triggerAt: 61_000, triggered: false, dismissed: false }]),
  });
  const migrated = migrateLegacyPreferences(memoryStorage(storage.dump()));
  assert.equal(migrated.avatarId, 'shibahu');
  assert.equal(sanitizePreferences({ avatarId: 'nanally' }).avatarId, 'nanally');
  assert.equal(migrated.backdropId, 'midnight-stage');
  assert.equal(migrated.persona, 'tsundere');
  assert.equal(migrated.petScale, 1.27);
  assert.equal(migrated.showVisualizer, false);
  assert.equal(migrated.safetyMode, false);
  assert.equal(migrated.preferSystemAudio, false);
  assert.equal(migrated.reminders.length, 1);
  assert.equal(migrated.reminders[0].title, '喝水');
});

test('corrupt legacy values fall back without discarding valid siblings', () => {
  const storage = memoryStorage({
    terpsi_avatar_v1: JSON.stringify('not-an-avatar'),
    terpsi_pet_scale_v1: 'not-a-number',
    terpsi_mcp_v1: JSON.stringify([{ id: 'bad', transport: 'smoke-signal' }]),
    terpsi_reminders_v1: JSON.stringify([{ id: 42 }, { id: 'ok', title: '  保持  ', triggerAt: 5 }]),
  });
  const migrated = migrateLegacyPreferences(storage);
  assert.equal(migrated.avatarId, 'lacrimosa');
  assert.equal(migrated.petScale, 1);
  assert.equal(migrated.mcpServers.length, DEFAULT_PREFERENCES.mcpServers.length);
  assert.equal(migrated.reminders.length, 1);
  assert.equal(migrated.reminders[0].title, '保持');
});

test('sanitizePreferences clamps scale and rejects unknown enum values', () => {
  const sanitized = sanitizePreferences({
    avatarId: 'custom',
    backdropId: 'neon-void',
    petScale: 99,
    showVisualizer: 'yes',
    roamEnabled: 'yes',
    persona: 'pirate',
    safetyMode: 0,
    lastTab: 'admin',
    reminders: null,
    mcpServers: 'nope',
  });
  assert.equal(sanitized.avatarId, 'lacrimosa');
  assert.equal(sanitized.backdropId, 'studio-dusk');
  assert.equal(sanitized.petScale, MAX_PET_SCALE);
  assert.equal(sanitized.showVisualizer, true);
  assert.equal(sanitized.roamEnabled, false);
  assert.equal(sanitized.persona, 'muse');
  assert.equal(sanitized.safetyMode, true);
  assert.equal(sanitized.lastTab, 'persona');
  assert.deepEqual(sanitized.reminders, []);
  assert.equal(sanitized.mcpServers.length, DEFAULT_PREFERENCES.mcpServers.length);

  assert.equal(clampPetScale(-10), MIN_PET_SCALE);
  assert.equal(clampPetScale(1.234), 1.23);
  assert.equal(clampPetScale(2), 2);
  assert.equal(clampPetScale('1.4'), 1.4);
  assert.equal(clampPetScale(Number.NaN), 1);
});

test('desktop scale fits the work area with the speech and chat bands visible', () => {
  const requested = { scale: 2, showBubble: true, showChat: true };
  const compactDisplay = { width: 1280, height: 728 };
  const fitted = fitPetScale(requested, compactDisplay);
  assert.equal(fitted, 1.96);
  assert.ok(Math.round(BASE_STAGE_HEIGHT * fitted) + BUBBLE_BAND + CHAT_BAND <= compactDisplay.height);
  assert.equal(fitPetScale({ ...requested, showBubble: false }, compactDisplay), 2);
  assert.equal(fitPetScale(requested, { width: 1920, height: 1040 }), 2);
});

test('save then load round-trips a sanitized document', () => {
  const storage = memoryStorage();
  const preferences: Preferences = {
    ...DEFAULT_PREFERENCES,
    avatarId: 'hitori',
    petScale: 1.15,
    roamEnabled: true,
    lastTab: 'appearance',
    reminders: [{ id: 'x', title: '伸展', createdAt: 10, triggerAt: 20, triggered: false, dismissed: false }],
  };
  savePreferences(preferences, storage);
  const raw = storage.dump()[PREFERENCES_STORAGE_KEY];
  assert.ok(raw.includes('"lastTab":"appearance"'));
  const loaded = loadPreferences(storage);
  assert.equal(loaded.avatarId, 'hitori');
  assert.equal(loaded.petScale, 1.15);
  assert.equal(loaded.roamEnabled, true);
  assert.equal(loaded.lastTab, 'appearance');
  assert.equal(loaded.reminders[0].title, '伸展');
});

test('a corrupt primary document falls back to legacy migration instead of defaults', () => {
  const storage = memoryStorage({
    [PREFERENCES_STORAGE_KEY]: '{not json',
    terpsi_avatar_v1: JSON.stringify('mochi'),
  });
  const loaded = loadPreferences(storage);
  assert.equal(loaded.avatarId, 'hitori');
});

test('legacy skill switches migrate and a saved external skill remains independently configurable', () => {
  const imported = parseSkillPackage(JSON.stringify({
    apiVersion: 1, id: 'test.tools', name: 'Test Tools', version: '2.0.0',
    capabilities: ['mcp.tools'], mcp: { url: 'https://example.com/mcp' },
  }));
  const reminder = { id: 'r1', title: '喝水', createdAt: 1, triggerAt: 50, triggered: false, dismissed: false };
  const migrated = sanitizePreferences({
    reminders: [reminder],
    mcpServers: [
      { id: 'desktop-reminders', name: 'Reminders', transport: 'builtin', enabled: false },
      { id: 'music-dj-control', name: 'Music', transport: 'builtin', enabled: false },
      { ...imported, enabled: true, tools: [{ name: 'weather', description: 'Check weather' }] },
    ],
  });
  assert.deepEqual(migrated.reminders, [reminder]);
  assert.deepEqual(migrated.mcpServers.filter((s) => s.enabled).map((s) => s.id), ['companion-settings', imported.id]);
  assert.deepEqual(getActiveMcpTools(migrated.mcpServers).map((tool) => tool.name), ['update_companion_settings', 'weather']);

  const storage = memoryStorage();
  savePreferences({
    ...migrated,
    companionSkills: { realtime: true, hourly: true, stretch: false },
    mcpServers: migrated.mcpServers.map((s) => ({ ...s, enabled: s.id === 'avatar-actions' })),
    quietCompanion: true,
  }, storage);
  const loaded = loadPreferences(storage);
  assert.deepEqual(loaded.companionSkills, { realtime: true, hourly: true, stretch: false });
  assert.equal(loaded.quietCompanion, true);
  assert.equal(loaded.mcpServers.find((s) => s.id === imported.id)?.skillVersion, '2.0.0');
  assert.deepEqual(getActiveMcpTools(loaded.mcpServers).map((tool) => tool.name), ['switch_avatar', 'trigger_dance_move', 'perform_custom_motion']);
});

test('renaming refreshes a preset SOUL and keeps an authored SOUL intact', () => {
  const preset = { ...DEFAULT_PREFERENCES, petName: '旧名字', personaDescription: renderSoulTemplate('muse', '旧名字') };
  assert.deepEqual(applyCompanionSettings(preset, { petName: '星灵', persona: 'assistant' }), {
    petName: '星灵', persona: 'assistant', personaDescription: renderSoulTemplate('assistant', '星灵'),
  });
  assert.deepEqual(applyCompanionSettings({ ...preset, personaDescription: '# 自己写的设定' }, { petName: '星灵' }), { petName: '星灵' });
});

test('adding built-in skills preserves previously configured external servers', () => {
  const external = Array.from({ length: 30 }, (_, index) => ({
    id: `server-${index}`, name: `Server ${index}`, transport: 'http', endpoint: 'https://example.com/mcp',
  }));
  const loaded = sanitizePreferences({ mcpServers: external });
  assert.deepEqual(loaded.mcpServers.filter((entry) => entry.transport !== 'builtin').map(({ id }) => id), external.map(({ id }) => id));
});

test('pet identity, SOUL description, and speech preferences are preserved and clamped', () => {
  const sanitized = sanitizePreferences({
    petName: '   ',
    persona: 'energetic',
    personaDescription: '  # SOUL\n喜欢半夜伴舞  ',
    activeCustomAvatarId: 'custom-123-abc',
    autoSpeakReplies: true,
    speechVoice: 'nova',
    lastTab: 'settings',
  });
  assert.equal(sanitized.petName, 'Terpsi');
  assert.equal(sanitized.persona, 'energetic');
  assert.equal(sanitized.personaDescription, '# SOUL\n喜欢半夜伴舞');
  assert.equal(sanitized.activeCustomAvatarId, 'custom-123-abc');
  assert.equal(sanitized.autoSpeakReplies, true);
  assert.equal(sanitized.speechVoice, 'nova');
  assert.equal(sanitized.lastTab, 'persona');
  assert.equal(sanitized.alwaysOnTop, true);
  assert.equal(sanitizePreferences({ alwaysOnTop: false }).alwaysOnTop, false);
  assert.equal(sanitizePreferences({ activeCustomAvatarId: '../bad' }).activeCustomAvatarId, null);
});

test('window layer applies high-priority topmost on Windows/macOS and clears cleanly in desktop mode', () => {
  const calls: string[] = [];
  const win = {
    isDestroyed: () => false,
    isVisible: () => true,
    setAlwaysOnTop: (flag: boolean, level?: string) => calls.push(`top:${flag}:${level ?? ''}`),
    setVisibleOnAllWorkspaces: (flag: boolean) => calls.push(`ws:${flag}`),
    moveTop: () => calls.push('moveTop'),
  };

  applyPetWindowLayer(win, { alwaysOnTop: true, concertMode: false, platform: 'win32' });
  assert.deepEqual(calls, ['top:true:screen-saver', 'moveTop']);

  calls.length = 0;
  applyPetWindowLayer(win, { alwaysOnTop: false, concertMode: false, platform: 'win32' });
  assert.deepEqual(calls, ['top:false:']);

  calls.length = 0;
  applyPetWindowLayer(win, { alwaysOnTop: true, concertMode: false, platform: 'darwin' });
  assert.deepEqual(calls, ['top:true:floating', 'ws:true']);

  calls.length = 0;
  applyPetWindowLayer(win, { alwaysOnTop: false, concertMode: true, platform: 'win32' });
  assert.deepEqual(calls, ['top:true:screen-saver', 'moveTop']);

  calls.length = 0;
  let active = true;
  const keepAlive = createTopmostKeepAlive(() => win, () => active, 'win32');
  keepAlive.reassert(true);
  assert.deepEqual(calls, ['top:true:screen-saver', 'moveTop']);
  active = false;
  calls.length = 0;
  keepAlive.reassert(true);
  assert.deepEqual(calls, []);
  keepAlive.dispose();
});

test('OS locale auto-detection and preference persistence cover en, zh-CN, and ja', () => {
  assert.equal(detectSystemLocale('en-US'), 'en');
  assert.equal(detectSystemLocale('fr-FR'), 'en');
  assert.equal(detectSystemLocale(''), 'en');
  assert.equal(detectSystemLocale('zh-CN'), 'zh-CN');
  assert.equal(detectSystemLocale('zh-Hans-SG'), 'zh-CN');
  assert.equal(detectSystemLocale('ja-JP'), 'ja');
  assert.equal(detectSystemLocale('JA'), 'ja');

  assert.equal(detectDesktopLocale('en-GB'), 'en');
  assert.equal(detectDesktopLocale('zh-TW'), 'zh-CN');
  assert.equal(detectDesktopLocale('ja-JP'), 'ja');

  assert.equal(sanitizePreferences({ locale: 'en' }).locale, 'en');
  assert.equal(sanitizePreferences({ locale: 'zh-CN' }).locale, 'zh-CN');
  assert.equal(sanitizePreferences({ locale: 'ja' }).locale, 'ja');
  assert.equal(sanitizePreferences({ locale: 'es-ES' }).locale, DEFAULT_PREFERENCES.locale);

  const storage = memoryStorage();
  savePreferences({ ...DEFAULT_PREFERENCES, locale: 'ja' }, storage);
  assert.equal(loadPreferences(storage).locale, 'ja');
});

test('trilingual bundles cover desktop menus, core catalogs, and AI language directives', () => {
  const enMenu = desktopMenuLabels('en', { companionName: 'Terpsi', awake: true });
  const zhMenu = desktopMenuLabels('zh-CN', { companionName: 'Terpsi', awake: false });
  const jaMenu = desktopMenuLabels('ja', { companionName: 'Terpsi', awake: true });
  assert.equal(enMenu.handbook, 'Partner Handbook');
  assert.equal(enMenu.sleep, 'Rest');
  assert.notEqual(zhMenu.handbook, enMenu.handbook);
  assert.notEqual(jaMenu.handbook, enMenu.handbook);
  assert.notEqual(jaMenu.handbook, zhMenu.handbook);

  assert.equal(translateText('Interface Language', undefined, 'en'), 'Interface Language');
  assert.notEqual(translateText('Interface Language', undefined, 'zh-CN'), 'Interface Language');
  assert.notEqual(translateText('Interface Language', undefined, 'ja'), 'Interface Language');
  assert.equal(translateText("{name}'s Partner Handbook", { name: 'Luna' }, 'en'), "Luna's Partner Handbook");

  for (const pose of PRESET_ACTIONS) {
    assert.ok(localizeActionLabel(pose.id, pose.label, 'en').length > 0);
    assert.ok(localizeActionLabel(pose.id, pose.label, 'ja').length > 0);
  }
  for (const clip of BUILTIN_MOTION_CLIPS) {
    assert.notEqual(localizeBuiltinMotion(clip.id, clip.name, clip.description, 'en').name, clip.name);
    assert.notEqual(localizeBuiltinMotion(clip.id, clip.name, clip.description, 'ja').name, clip.name);
  }
  for (const backdrop of BACKDROPS) {
    assert.notEqual(localizeBackdrop(backdrop.id, backdrop.label, backdrop.hint, 'en').label, backdrop.label);
    assert.notEqual(localizeBackdrop(backdrop.id, backdrop.label, backdrop.hint, 'ja').label, backdrop.label);
  }
  for (const persona of PERSONA_PRESETS) {
    const fb = { label: persona.label, tagline: persona.tagline, description: persona.defaultDescription };
    assert.notEqual(localizePersona(persona.id, fb, 'zh-CN').label, persona.label);
    assert.notEqual(localizePersona(persona.id, fb, 'ja').label, persona.label);
  }

  assert.ok(getAiLanguageDirective('en').includes('English'));
  assert.ok(getAiLanguageDirective('zh-CN').includes('Simplified Chinese'));
  assert.ok(getAiLanguageDirective('ja').includes('Japanese'));

  const soulEn = renderSoulTemplate('muse', 'Terpsi', 'en');
  const soulZh = renderSoulTemplate('muse', 'Terpsi', 'zh-CN');
  const soulJa = renderSoulTemplate('muse', 'Terpsi', 'ja');
  assert.ok(soulEn.includes('Core Truths'));
  assert.equal(/[\u4e00-\u9fff]/.test(soulEn), false);
  assert.ok(soulZh.includes('核心性格'));
  assert.ok(soulJa.includes('コア性格'));

  const withBubble = layoutMetrics({ scale: 1, showBubble: true, showChat: false, placement: 'top' });
  const withoutBubble = layoutMetrics({ scale: 1, showBubble: false, showChat: false, placement: 'top' });
  assert.deepEqual(withoutBubble, withBubble);

  assert.equal(translateText('About', undefined, 'zh-CN'), '关于');
  assert.notEqual(translateText('About', undefined, 'ja'), 'About');
  const aboutStorage = memoryStorage();
  savePreferences({ ...DEFAULT_PREFERENCES, lastTab: 'about' }, aboutStorage);
  assert.equal(loadPreferences(aboutStorage).lastTab, 'about');
});
