'use client';

import { useEffect, useState } from 'react';
import { Keyboard, RotateCcw } from 'lucide-react';
import { useTranslation } from '@/lib/i18n';
import {
  eventToCombo,
  findShortcutByCombo,
  getBinding,
  SHORTCUT_CATEGORIES,
  SHORTCUT_DEFINITIONS,
  useShortcutStore,
  type ShortcutId,
} from '@/lib/shortcuts';
import { ShortcutKeys } from '@/components/shortcuts';
import { SettingsCard } from './SettingsCard';

/** Settings tab that lists every shortcut and lets the user rebind it. */
export function KeyboardShortcutsPanel() {
  const { t } = useTranslation();
  const overrides = useShortcutStore((state) => state.overrides);
  const setBinding = useShortcutStore((state) => state.setBinding);
  const resetBinding = useShortcutStore((state) => state.resetBinding);
  const resetAll = useShortcutStore((state) => state.resetAll);
  const openHelp = useShortcutStore((state) => state.openHelp);
  const setRecording = useShortcutStore((state) => state.setRecording);

  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null);
  const [conflict, setConflict] = useState<{
    id: ShortcutId;
    clashWith: ShortcutId;
  } | null>(null);

  useEffect(() => {
    setRecording(recordingId !== null);
    if (!recordingId) return;

    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setRecordingId(null);
        return;
      }

      const combo = eventToCombo(event);
      if (!combo) return; // Wait for a non-modifier key.

      const clash = findShortcutByCombo(combo, overrides, recordingId);
      if (clash) {
        setConflict({ id: recordingId, clashWith: clash.id });
        return;
      }

      setBinding(recordingId, combo);
      setConflict(null);
      setRecordingId(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingId, overrides, setBinding, setRecording]);

  // Never leave the global handler disabled after leaving the tab.
  useEffect(() => () => setRecording(false), [setRecording]);

  const startRecording = (id: ShortcutId) => {
    setConflict(null);
    setRecordingId((current) => (current === id ? null : id));
  };

  return (
    <SettingsCard
      title={t('shortcuts.title')}
      description={t('shortcuts.description')}
    >
      <div className="space-y-6">
        {SHORTCUT_CATEGORIES.map((category) => (
          <div key={category}>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-neutral-200/50">
              {t(`shortcuts.categories.${category}`)}
            </h3>
            <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
              {SHORTCUT_DEFINITIONS.filter(
                (definition) => definition.category === category,
              ).map((definition) => {
                const isRecording = recordingId === definition.id;
                const isCustom = overrides[definition.id] !== undefined;
                return (
                  <li
                    key={definition.id}
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">
                        {t(`shortcuts.actions.${definition.id}`)}
                      </p>
                      {conflict?.id === definition.id && (
                        <p role="alert" className="mt-1 text-xs text-red-300">
                          {t('shortcuts.conflict', {
                            action: t(
                              `shortcuts.actions.${conflict.clashWith}`,
                            ),
                          })}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {isRecording ? (
                        <span
                          aria-live="polite"
                          className="rounded-md border border-brand-accent/50 bg-brand-accent/10 px-2 py-1 text-xs font-semibold text-brand-accent"
                        >
                          {t('shortcuts.pressKeys')}
                        </span>
                      ) : (
                        <ShortcutKeys
                          combo={getBinding(definition.id, overrides)}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => startRecording(definition.id)}
                        aria-pressed={isRecording}
                        className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/10"
                      >
                        {isRecording
                          ? t('common.cancel')
                          : t('shortcuts.change')}
                      </button>
                      {isCustom && !isRecording && (
                        <button
                          type="button"
                          onClick={() => resetBinding(definition.id)}
                          title={t('shortcuts.reset')}
                          aria-label={`${t('shortcuts.reset')}: ${t(`shortcuts.actions.${definition.id}`)}`}
                          className="rounded-lg p-1.5 text-neutral-200/60 transition-colors hover:bg-white/10 hover:text-white"
                        >
                          <RotateCcw size={14} />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={openHelp}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            <Keyboard size={16} />
            {t('shortcuts.helpTitle')}
          </button>
          <button
            type="button"
            onClick={() => {
              setRecordingId(null);
              setConflict(null);
              resetAll();
            }}
            disabled={Object.keys(overrides).length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            <RotateCcw size={16} />
            {t('shortcuts.resetAll')}
          </button>
        </div>
      </div>
    </SettingsCard>
  );
}
