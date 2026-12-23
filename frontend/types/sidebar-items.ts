import { LucideIcon } from 'lucide-react';
import type { TranslationPath } from '@/lib/i18n';

export interface navItems {
  name: string;
  href: string;
  icon: LucideIcon;
  /** i18n key for the label; `name` is the English fallback. */
  translationKey?: TranslationPath;
}
