/**
 * DesktopI18n — OS locale detection and localized Electron tray/menu strings
 * for Simplified Chinese (zh-CN), English (en), and Japanese (ja).
 *
 * CALLING SPEC:
 *   APP_LOCALES: readonly ['zh-CN', 'en', 'ja']
 *   detectSystemLocale(raw?: string) -> 'zh-CN' | 'en' | 'ja'
 *   normalizeLocale(value: unknown, fallback?: 'zh-CN' | 'en' | 'ja') -> 'zh-CN' | 'en' | 'ja'
 *   desktopMenuLabels(locale, { companionName, awake }) -> { tooltip, exitConcert, handbook, chat, sleep, alwaysOnTop, quit }
 *   Side effects: None (pure deterministic lookup).
 */

export const APP_LOCALES = ['zh-CN', 'en', 'ja'];

export function detectSystemLocale(raw) {
  const tag = String(raw || '').trim().toLowerCase();
  if (tag.startsWith('ja')) return 'ja';
  if (tag.startsWith('zh')) return 'zh-CN';
  return 'en';
}

export function normalizeLocale(value, fallback = 'en') {
  if (value === 'en' || value === 'ja' || value === 'zh-CN') return value;
  return fallback;
}

export function desktopMenuLabels(locale, { companionName = 'Terpsi', awake = true }) {
  const safeName = String(companionName || 'Terpsi').replaceAll('&', '&&');
  const loc = normalizeLocale(locale);
  if (loc === 'zh-CN') {
    return {
      tooltip: `${companionName} · 桌面搭子`,
      exitConcert: '退出全屏舞台',
      handbook: '伙伴手册',
      chat: `和 ${safeName} 对话`,
      sleep: awake ? '让我休息' : '叫醒我',
      alwaysOnTop: '始终置顶（在最前面）',
      quit: '退出 Terpsi',
    };
  }
  if (loc === 'ja') {
    return {
      tooltip: `${companionName} · デスクトップ相棒`,
      exitConcert: 'フルスクリーン演出を終了',
      handbook: 'パートナー手帳',
      chat: `${safeName} と話す`,
      sleep: awake ? 'おやすみ' : '起こす',
      alwaysOnTop: '常に最前面に表示',
      quit: 'Terpsi を終了',
    };
  }
  return {
    tooltip: `${companionName} · Desktop Companion`,
    exitConcert: 'Exit Fullscreen Stage',
    handbook: 'Partner Handbook',
    chat: `Chat with ${safeName}`,
    sleep: awake ? 'Rest' : 'Wake Up',
    alwaysOnTop: 'Always on Top',
    quit: 'Quit Terpsi',
  };
}
