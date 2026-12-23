'use client';

import Link from 'next/link';
import { BaseModal } from '@/components/modals/BaseModal';
import { useTranslation } from '@/lib/i18n';
import {
  getBinding,
  SHORTCUT_CATEGORIES,
  SHORTCUT_DEFINITIONS,
  useShortcutStore,
} from '@/lib/shortcuts';
import { ShortcutKeys } from './ShortcutKeys';

/** Help overlay listing every shortcut; opened with the `?` key. */
export function ShortcutsHelpOverlay() {
  const { t } = useTranslation();
  const helpOpen = useShortcutStore((state) => state.helpOpen);
  const closeHelp = useShortcutStore((state) => state.closeHelp);
  const overrides = useShortcutStore((state) => state.overrides);

  return (
    <BaseModal
      isOpen={helpOpen}
      onClose={closeHelp}
      title={t('shortcuts.helpTitle')}
      subtitle={t('shortcuts.helpHint')}
      size="md"
    >
      <div className="grid gap-6 md:grid-cols-2">
        {SHORTCUT_CATEGORIES.map((category) => (
          <section key={category}>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-neutral-200/50">
              {t(`shortcuts.categories.${category}`)}
            </h3>
            <ul className="space-y-2">
              {SHORTCUT_DEFINITIONS.filter(
                (definition) => definition.category === category,
              ).map((definition) => (
                <li
                  key={definition.id}
                  className="flex items-center justify-between gap-4 rounded-lg bg-white/5 px-3 py-2 text-sm text-neutral-100"
                >
                  <span>{t(`shortcuts.actions.${definition.id}`)}</span>
                  <ShortcutKeys combo={getBinding(definition.id, overrides)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-6 text-sm text-neutral-200/60">
        {t('shortcuts.description')}{' '}
        <Link
          href="/settings#shortcuts"
          onClick={closeHelp}
          className="font-semibold text-brand-accent hover:underline"
        >
          {t('settings.tabs.shortcuts')}
        </Link>
      </p>
    </BaseModal>
  );
}
