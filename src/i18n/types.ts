/**
 * I18nTypes — Supported application locales, OS locale auto-detection, and bundle contracts.
 *
 * CALLING SPEC:
 *   AppLocale = 'zh-CN' | 'en' | 'ja'
 *   APP_LOCALES, LOCALE_OPTIONS
 *   detectSystemLocale(rawLocale?: string) -> AppLocale
 *   normalizeLocale(value: unknown, fallback?: AppLocale) -> AppLocale
 *   Side effects: None.
 */

export const APP_LOCALES = ['zh-CN', 'en', 'ja'] as const;
export type AppLocale = (typeof APP_LOCALES)[number];

export interface LocaleOption {
  id: AppLocale;
  nativeLabel: string;
  shortLabel: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { id: 'en', nativeLabel: 'English', shortLabel: 'EN' },
  { id: 'zh-CN', nativeLabel: '简体中文', shortLabel: 'ZH' },
  { id: 'ja', nativeLabel: '日本語', shortLabel: 'JA' },
];

export function detectSystemLocale(rawLocale?: string): AppLocale {
  let candidate = rawLocale;
  if (candidate === undefined && typeof navigator !== 'undefined') {
    candidate = navigator.languages?.[0] ?? navigator.language;
  }
  if (candidate === undefined) {
    try {
      candidate = Intl.DateTimeFormat().resolvedOptions().locale;
    } catch {
      candidate = 'en';
    }
  }
  const tag = String(candidate || '').trim().toLowerCase();
  if (tag.startsWith('ja')) return 'ja';
  if (tag.startsWith('zh')) return 'zh-CN';
  return 'en';
}

export function normalizeLocale(value: unknown, fallback: AppLocale = detectSystemLocale()): AppLocale {
  if (value === 'en' || value === 'ja' || value === 'zh-CN') return value;
  return fallback;
}

export interface LocaleBundle {
  messages: Record<string, string>;
  avatarNames: Record<string, string>;
  actionCategories: Record<string, string>;
  actions: Record<string, string>;
  builtinMotions: Record<string, { name: string; description: string }>;
  backdrops: Record<string, { label: string; hint: string }>;
  personas: Record<string, { label: string; tagline: string; description: string }>;
  danceStages: Record<string, string>;
}
