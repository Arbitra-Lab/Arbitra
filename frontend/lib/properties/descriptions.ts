/**
 * Multi-language property descriptions. Landlords can write a listing
 * description in several languages; search results show the one matching the
 * viewer's preferred language and fall back to English, then to the plain
 * `description` field.
 */

import { LOCALE_OPTIONS, type SupportedLocale } from '@/lib/i18n';

export type LocalizedDescriptions = Partial<Record<SupportedLocale, string>>;

/** Shortest description accepted as "complete" for a language. */
export const MIN_DESCRIPTION_LENGTH = 30;
export const MAX_DESCRIPTION_LENGTH = 5000;

/** Languages every listing editor starts with. */
export const DEFAULT_EDITOR_LOCALES: SupportedLocale[] = ['en', 'es'];

export const DESCRIPTION_DRAFT_KEY = (propertyId: string) =>
  `arbitra_property_descriptions:${propertyId}`;

export function getLocaleLabel(code: SupportedLocale): string {
  return LOCALE_OPTIONS.find((option) => option.code === code)?.label ?? code;
}

export function getLocalizedDescription(
  property: {
    description?: string | null;
    descriptions?: LocalizedDescriptions | null;
  },
  locale: SupportedLocale,
): string {
  const translations = property.descriptions ?? {};
  return (
    translations[locale]?.trim() ||
    translations.en?.trim() ||
    property.description?.trim() ||
    ''
  );
}

export type DescriptionIssue = 'missing' | 'too_short';

export interface DescriptionValidation {
  complete: boolean;
  issues: Partial<Record<SupportedLocale, DescriptionIssue>>;
}

/** Checks that every selected language has a usable description. */
export function validateDescriptions(
  descriptions: LocalizedDescriptions,
  locales: SupportedLocale[],
): DescriptionValidation {
  const issues: DescriptionValidation['issues'] = {};
  for (const locale of locales) {
    const text = descriptions[locale]?.trim() ?? '';
    if (!text) issues[locale] = 'missing';
    else if (text.length < MIN_DESCRIPTION_LENGTH) issues[locale] = 'too_short';
  }
  return { complete: Object.keys(issues).length === 0, issues };
}

export interface DescriptionDraft {
  locales: SupportedLocale[];
  descriptions: LocalizedDescriptions;
  savedAt: string;
}

export function readDescriptionDraft(
  propertyId: string,
): DescriptionDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DESCRIPTION_DRAFT_KEY(propertyId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DescriptionDraft>;
    const known = new Set(LOCALE_OPTIONS.map((option) => option.code));
    const locales = (parsed.locales ?? []).filter((code) => known.has(code));
    if (!locales.length || !parsed.descriptions) return null;
    return {
      locales,
      descriptions: parsed.descriptions,
      savedAt: parsed.savedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeDescriptionDraft(
  propertyId: string,
  draft: DescriptionDraft,
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(
      DESCRIPTION_DRAFT_KEY(propertyId),
      JSON.stringify(draft),
    );
    return true;
  } catch {
    return false;
  }
}
