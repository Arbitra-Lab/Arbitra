'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ar, en, es, fr, type TranslationKeys } from './translations';

// ─── Types ───────────────────────────────────────────────────────────────────

export type SupportedLocale = 'en' | 'es' | 'fr' | 'ar';

export interface LocaleOption {
  code: SupportedLocale;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}

export const LOCALE_OPTIONS: LocaleOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', dir: 'ltr' },
  { code: 'fr', label: 'French', nativeLabel: 'Français', dir: 'ltr' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', dir: 'rtl' },
];

const TRANSLATIONS: Record<SupportedLocale, TranslationKeys> = {
  en,
  es,
  fr,
  ar,
};

export const DEFAULT_LOCALE: SupportedLocale = 'en';

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return LOCALE_OPTIONS.some((option) => option.code === value);
}

/** Text direction for a locale (`rtl` for Arabic). */
export function getLocaleDirection(locale: SupportedLocale): 'ltr' | 'rtl' {
  return LOCALE_OPTIONS.find((option) => option.code === locale)?.dir ?? 'ltr';
}

// ─── Store ───────────────────────────────────────────────────────────────────

interface I18nState {
  locale: SupportedLocale;
}

interface I18nActions {
  setLocale: (locale: SupportedLocale) => void;
}

type I18nStore = I18nState & I18nActions;

export const useI18nStore = create<I18nStore>()(
  persist(
    (set) => ({
      locale: DEFAULT_LOCALE,
      setLocale: (locale) => set({ locale }),
    }),
    // Rehydrated after mount (StoreHydrator) so server and first client
    // render agree; the saved language is applied right after.
    { name: 'arbitra-locale', skipHydration: true },
  ),
);

// ─── Hook ────────────────────────────────────────────────────────────────────

type NestedKeyOf<T> = T extends object
  ? {
      [K in keyof T]: K extends string
        ? T[K] extends object
          ? `${K}.${NestedKeyOf<T[K]>}`
          : K
        : never;
    }[keyof T]
  : never;

export type TranslationPath = NestedKeyOf<TranslationKeys>;

function getNestedValue(obj: Record<string, unknown>, path: string): string {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return path;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : path;
}

export type TranslationVars = Record<string, string | number>;

function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/**
 * Primary i18n hook. Returns a `t()` function and locale helpers.
 *
 * @example
 * const { t, locale, setLocale } = useTranslation();
 * <p>{t('common.save')}</p>
 * <p>{t('contacts.agreementCount', { count: 3 })}</p>
 */
export function useTranslation() {
  const { locale, setLocale } = useI18nStore();
  const dict = TRANSLATIONS[
    isSupportedLocale(locale) ? locale : DEFAULT_LOCALE
  ] as unknown as Record<string, unknown>;

  function t(key: TranslationPath, vars?: TranslationVars): string {
    return interpolate(getNestedValue(dict, key), vars);
  }

  return {
    t,
    locale,
    setLocale,
    dir: getLocaleDirection(locale),
    localeOptions: LOCALE_OPTIONS,
  };
}
