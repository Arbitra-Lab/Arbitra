'use client';

import { useEffect } from 'react';
import {
  getLocaleDirection,
  isSupportedLocale,
  useI18nStore,
} from '@/lib/i18n';

/**
 * Keeps `<html lang>` and `<html dir>` in step with the persisted locale so
 * the whole UI flips to right-to-left for Arabic and back again on change.
 */
export function LocaleSync() {
  const locale = useI18nStore((state) => state.locale);

  useEffect(() => {
    const safeLocale = isSupportedLocale(locale) ? locale : 'en';
    document.documentElement.lang = safeLocale;
    document.documentElement.dir = getLocaleDirection(safeLocale);
  }, [locale]);

  return null;
}
