/**
 * I18n — Reactive trilingual store (`en` / `zh-CN` / `ja`) with OS locale auto-detection
 * and English canonical message keys so component code stays free of CJK literals.
 *
 * CALLING SPEC:
 *   getAppLocale() -> AppLocale
 *   setAppLocale(locale: AppLocale) -> void
 *   useI18n() -> { locale, t, localizeAvatarName, localizeActionLabel, localizeActionCategory,
 *                  localizeBuiltinMotion, localizeBackdrop, localizePersona, localizeDanceStage }
 *   translateText(enKey: string, vars?: Record<string, string | number>, locale?: AppLocale) -> string
 *   getAiLanguageDirective(locale?: AppLocale) -> string
 *   Side effects: Updates module locale state, document.documentElement.lang, and notifies subscribed React components.
 */
import { useSyncExternalStore } from 'react';
import { EN_BUNDLE } from './en';
import { JA_BUNDLE } from './ja';
import { ZH_CN_BUNDLE } from './zh-CN';
import { detectSystemLocale, normalizeLocale, type AppLocale, type LocaleBundle } from './types';

export {
  APP_LOCALES,
  LOCALE_OPTIONS,
  detectSystemLocale,
  normalizeLocale,
  type AppLocale,
  type LocaleOption,
} from './types';

const BUNDLES: Record<AppLocale, LocaleBundle> = {
  en: EN_BUNDLE,
  'zh-CN': ZH_CN_BUNDLE,
  ja: JA_BUNDLE,
};

let currentLocale: AppLocale = detectSystemLocale();
const listeners = new Set<() => void>();

export function getAppLocale(): AppLocale {
  return currentLocale;
}

export function setAppLocale(next: AppLocale): void {
  const normalized = normalizeLocale(next);
  if (normalized === currentLocale) return;
  currentLocale = normalized;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalized;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => (
    key in vars ? String(vars[key]) : `{${key}}`
  ));
}

export function translateText(
  enKey: string,
  vars?: Record<string, string | number>,
  locale: AppLocale = currentLocale,
): string {
  const template = locale === 'en' ? enKey : (BUNDLES[locale].messages[enKey] ?? enKey);
  return interpolate(template, vars);
}

export function localizeAvatarName(id: string, fallback: string, locale: AppLocale = currentLocale): string {
  return BUNDLES[locale].avatarNames[id] ?? fallback;
}

export function localizeActionCategory(id: string, fallback: string, locale: AppLocale = currentLocale): string {
  return BUNDLES[locale].actionCategories[id] ?? fallback;
}

export function localizeActionLabel(id: string, fallback: string, locale: AppLocale = currentLocale): string {
  return BUNDLES[locale].actions[id] ?? fallback;
}

export function localizeBuiltinMotion(
  id: string,
  fallbackName: string,
  fallbackDesc: string,
  locale: AppLocale = currentLocale,
): { name: string; description: string } {
  return BUNDLES[locale].builtinMotions[id] ?? { name: fallbackName, description: fallbackDesc };
}

export function localizeBackdrop(
  id: string,
  fallbackLabel: string,
  fallbackHint: string,
  locale: AppLocale = currentLocale,
): { label: string; hint: string } {
  return BUNDLES[locale].backdrops[id] ?? { label: fallbackLabel, hint: fallbackHint };
}

export function localizePersona(
  id: string,
  fallback: { label: string; tagline: string; description: string },
  locale: AppLocale = currentLocale,
): { label: string; tagline: string; description: string } {
  return BUNDLES[locale].personas[id] ?? fallback;
}

export function localizeDanceStage(stage: string, fallback: string, locale: AppLocale = currentLocale): string {
  return BUNDLES[locale].danceStages[stage] ?? fallback;
}

export function getAiLanguageDirective(locale: AppLocale = currentLocale): string {
  if (locale === 'zh-CN') return '\n\n[Language Preference]\nAlways reply concisely in natural Simplified Chinese unless the user explicitly writes in another language.';
  if (locale === 'ja') return '\n\n[Language Preference]\nAlways reply concisely in natural Japanese unless the user explicitly writes in another language.';
  return '\n\n[Language Preference]\nAlways reply concisely in natural English unless the user explicitly writes in another language.';
}

function createLocalizers(locale: AppLocale) {
  return {
    locale,
    t: (enKey: string, vars?: Record<string, string | number>) => translateText(enKey, vars, locale),
    localizeAvatarName: (id: string, fallback: string) => localizeAvatarName(id, fallback, locale),
    localizeActionCategory: (id: string, fallback: string) => localizeActionCategory(id, fallback, locale),
    localizeActionLabel: (id: string, fallback: string) => localizeActionLabel(id, fallback, locale),
    localizeBuiltinMotion: (id: string, name: string, desc: string) => localizeBuiltinMotion(id, name, desc, locale),
    localizeBackdrop: (id: string, label: string, hint: string) => localizeBackdrop(id, label, hint, locale),
    localizePersona: (id: string, fb: { label: string; tagline: string; description: string }) => localizePersona(id, fb, locale),
    localizeDanceStage: (stage: string, fallback: string) => localizeDanceStage(stage, fallback, locale),
  };
}

// Stable function references let memoized labels and lists survive panel updates.
const LOCALIZERS = {
  en: createLocalizers('en'),
  'zh-CN': createLocalizers('zh-CN'),
  ja: createLocalizers('ja'),
};

export function useI18n() {
  const locale = useSyncExternalStore(subscribe, getAppLocale, getAppLocale);
  return LOCALIZERS[locale];
}
