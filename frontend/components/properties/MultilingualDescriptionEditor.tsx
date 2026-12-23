'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { LOCALE_OPTIONS, type SupportedLocale } from '@/lib/i18n';
import {
  DEFAULT_EDITOR_LOCALES,
  MAX_DESCRIPTION_LENGTH,
  MIN_DESCRIPTION_LENGTH,
  getLocaleLabel,
  readDescriptionDraft,
  validateDescriptions,
  writeDescriptionDraft,
  type LocalizedDescriptions,
} from '@/lib/properties/descriptions';

interface MultilingualDescriptionEditorProps {
  propertyId: string;
  initialDescriptions?: LocalizedDescriptions;
  onSaved?: (descriptions: LocalizedDescriptions) => void;
}

type AutoSaveState = 'idle' | 'saving' | 'saved' | 'local' | 'error';

const AUTOSAVE_DELAY_MS = 800;

/**
 * Property description editor with one tab per language. On wide screens the
 * selected languages are edited side-by-side; on phones the active tab is
 * shown. Changes are auto-saved as a draft, and "Save" checks that every
 * selected language has a complete description before publishing.
 */
export function MultilingualDescriptionEditor({
  propertyId,
  initialDescriptions = {},
  onSaved,
}: MultilingualDescriptionEditorProps) {
  const [locales, setLocales] = useState<SupportedLocale[]>(() => {
    const fromInitial = LOCALE_OPTIONS.map((option) => option.code).filter(
      (code) => initialDescriptions[code],
    );
    return Array.from(new Set([...DEFAULT_EDITOR_LOCALES, ...fromInitial]));
  });
  const [descriptions, setDescriptions] =
    useState<LocalizedDescriptions>(initialDescriptions);
  const [activeLocale, setActiveLocale] = useState<SupportedLocale>('en');
  const [autoSave, setAutoSave] = useState<AutoSaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [showValidation, setShowValidation] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishMessage, setPublishMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);

  // Restore a saved draft for this property.
  useEffect(() => {
    const draft = readDescriptionDraft(propertyId);
    if (!draft) return;
    setLocales(draft.locales);
    setDescriptions((current) => ({ ...current, ...draft.descriptions }));
    setLastSavedAt(draft.savedAt);
    setAutoSave('saved');
  }, [propertyId]);

  // Debounced auto-save of every edit.
  useEffect(() => {
    if (!dirtyRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      const savedAt = new Date().toISOString();
      setAutoSave('saving');
      const storedLocally = writeDescriptionDraft(propertyId, {
        locales,
        descriptions,
        savedAt,
      });
      try {
        await apiClient.patch(
          `/properties/${encodeURIComponent(propertyId)}/descriptions/draft`,
          { locales, descriptions },
        );
        setAutoSave('saved');
      } catch {
        // The draft is still kept on this device when storage is available.
        setAutoSave(storedLocally ? 'local' : 'error');
      }
      setLastSavedAt(savedAt);
    }, AUTOSAVE_DELAY_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [descriptions, locales, propertyId]);

  const validation = useMemo(
    () => validateDescriptions(descriptions, locales),
    [descriptions, locales],
  );
  const availableLocales = LOCALE_OPTIONS.filter(
    (option) => !locales.includes(option.code),
  );

  const updateDescription = (locale: SupportedLocale, text: string) => {
    dirtyRef.current = true;
    setPublishMessage(null);
    setDescriptions((current) => ({ ...current, [locale]: text }));
  };

  const addLocale = (locale: SupportedLocale) => {
    dirtyRef.current = true;
    setLocales((current) => [...current, locale]);
    setActiveLocale(locale);
  };

  const removeLocale = (locale: SupportedLocale) => {
    if (locale === 'en') return;
    dirtyRef.current = true;
    setLocales((current) => current.filter((code) => code !== locale));
    setDescriptions((current) => {
      const next = { ...current };
      delete next[locale];
      return next;
    });
    if (activeLocale === locale) setActiveLocale('en');
  };

  const handlePublish = async () => {
    setShowValidation(true);
    if (!validation.complete) {
      const firstMissing = locales.find((code) => validation.issues[code]);
      if (firstMissing) setActiveLocale(firstMissing);
      setPublishMessage({
        type: 'error',
        text: 'Complete the description in every language before saving.',
      });
      return;
    }

    const payload = Object.fromEntries(
      locales.map((code) => [code, descriptions[code]?.trim() ?? '']),
    ) as LocalizedDescriptions;

    setPublishing(true);
    try {
      await apiClient.patch(`/properties/${encodeURIComponent(propertyId)}`, {
        description: payload.en,
        descriptions: payload,
      });
      setPublishMessage({
        type: 'success',
        text: `Saved descriptions in ${locales.length} languages.`,
      });
      onSaved?.(payload);
    } catch {
      setPublishMessage({
        type: 'error',
        text: 'Could not save the listing. Your draft is kept — try again.',
      });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <section
      aria-labelledby="description-editor-heading"
      className="rounded-3xl border border-white/10 bg-white/5 p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id="description-editor-heading"
            className="text-lg font-bold text-white"
          >
            Listing description
          </h2>
          <p className="mt-1 text-sm text-neutral-200/60">
            Write the description in each language. Tenants see the version
            that matches their preferred language.
          </p>
        </div>
        <AutoSaveIndicator state={autoSave} savedAt={lastSavedAt} />
      </div>

      {/* Language tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="tablist"
          aria-label="Description languages"
          className="flex flex-wrap gap-2"
        >
          {locales.map((code) => {
            const issue = validation.issues[code];
            return (
              <div
                key={code}
                className={`flex items-center rounded-xl border text-sm ${
                  activeLocale === code
                    ? 'border-brand-accent/50 bg-brand-accent/10 text-white'
                    : 'border-white/10 bg-white/5 text-neutral-200/70'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  id={`description-tab-${code}`}
                  aria-selected={activeLocale === code}
                  aria-controls={`description-panel-${code}`}
                  onClick={() => setActiveLocale(code)}
                  className="flex items-center gap-1.5 px-3 py-2 font-semibold"
                >
                  {issue ? (
                    <AlertCircle
                      size={14}
                      className="text-amber-400"
                      aria-label="Incomplete"
                    />
                  ) : (
                    <CheckCircle2
                      size={14}
                      className="text-emerald-400"
                      aria-label="Complete"
                    />
                  )}
                  {getLocaleLabel(code)}
                </button>
                {code !== 'en' && (
                  <button
                    type="button"
                    aria-label={`Remove ${getLocaleLabel(code)}`}
                    onClick={() => removeLocale(code)}
                    className="pr-2 text-neutral-200/50 hover:text-white"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {availableLocales.length > 0 && (
          <label className="flex items-center gap-1.5 rounded-xl border border-dashed border-white/20 px-3 py-2 text-sm text-neutral-200/70">
            <Plus size={14} />
            <span className="sr-only">Add language</span>
            <select
              aria-label="Add language"
              value=""
              onChange={(event) => {
                if (event.target.value) {
                  addLocale(event.target.value as SupportedLocale);
                }
              }}
              className="bg-transparent text-sm focus:outline-none"
            >
              <option value="" className="bg-slate-900">
                Add language
              </option>
              {availableLocales.map((option) => (
                <option
                  key={option.code}
                  value={option.code}
                  className="bg-slate-900"
                >
                  {option.label} ({option.nativeLabel})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Side-by-side editors */}
      <div
        className={`grid gap-4 ${locales.length > 1 ? 'md:grid-cols-2' : ''} ${
          locales.length > 2 ? 'xl:grid-cols-3' : ''
        }`}
      >
        {locales.map((code) => {
          const option = LOCALE_OPTIONS.find((item) => item.code === code);
          const text = descriptions[code] ?? '';
          const issue = showValidation ? validation.issues[code] : undefined;
          return (
            <div
              key={code}
              role="tabpanel"
              id={`description-panel-${code}`}
              aria-labelledby={`description-tab-${code}`}
              className={`flex-col gap-2 ${
                activeLocale === code ? 'flex' : 'hidden md:flex'
              }`}
            >
              <label
                htmlFor={`description-${code}`}
                className="text-xs font-bold uppercase tracking-widest text-neutral-200/60"
              >
                {getLocaleLabel(code)}
                {option && option.nativeLabel !== option.label
                  ? ` · ${option.nativeLabel}`
                  : ''}
              </label>
              <textarea
                id={`description-${code}`}
                lang={code}
                dir={option?.dir ?? 'ltr'}
                value={text}
                maxLength={MAX_DESCRIPTION_LENGTH}
                rows={10}
                onFocus={() => setActiveLocale(code)}
                onChange={(event) =>
                  updateDescription(code, event.target.value)
                }
                aria-invalid={Boolean(issue)}
                aria-describedby={`description-${code}-hint`}
                placeholder={`Describe the property in ${getLocaleLabel(code)}…`}
                className={`w-full resize-y rounded-xl border bg-white/5 px-4 py-3 text-sm text-white placeholder:text-neutral-500/50 focus:outline-none focus:ring-2 focus:ring-brand-accent/30 ${
                  issue ? 'border-amber-500/50' : 'border-white/10'
                }`}
              />
              <p
                id={`description-${code}-hint`}
                className={`text-xs ${issue ? 'text-amber-400' : 'text-neutral-200/40'}`}
              >
                {issue === 'missing'
                  ? 'A description is required in this language.'
                  : issue === 'too_short'
                    ? `Use at least ${MIN_DESCRIPTION_LENGTH} characters.`
                    : `${text.trim().length} / ${MAX_DESCRIPTION_LENGTH} characters`}
              </p>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
        <p
          aria-live="polite"
          className={`text-sm ${
            publishMessage?.type === 'error'
              ? 'text-red-400'
              : publishMessage?.type === 'success'
                ? 'text-emerald-400'
                : 'text-neutral-200/60'
          }`}
        >
          {publishMessage?.text ??
            (validation.complete
              ? `All ${locales.length} languages are complete.`
              : `${Object.keys(validation.issues).length} of ${locales.length} languages need a description.`)}
        </p>
        <button
          type="button"
          onClick={handlePublish}
          disabled={publishing}
          className="flex min-h-11 items-center gap-2 rounded-xl bg-brand-blue px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-dark disabled:opacity-50"
        >
          {publishing && <Loader2 size={14} className="animate-spin" />}
          Save listing
        </button>
      </div>
    </section>
  );
}

function AutoSaveIndicator({
  state,
  savedAt,
}: {
  state: AutoSaveState;
  savedAt: string | null;
}) {
  if (state === 'idle') return null;
  const when = savedAt
    ? formatDistanceToNow(new Date(savedAt), { addSuffix: true })
    : '';
  return (
    <p
      aria-live="polite"
      className="flex items-center gap-1.5 text-xs text-neutral-200/60"
    >
      {state === 'saving' ? (
        <>
          <Loader2 size={14} className="animate-spin" /> Saving draft…
        </>
      ) : state === 'local' ? (
        <>
          <CloudOff size={14} className="text-amber-400" /> Draft saved on this
          device {when}
        </>
      ) : state === 'error' ? (
        <>
          <AlertCircle size={14} className="text-red-400" /> Draft not saved
        </>
      ) : (
        <>
          <Cloud size={14} className="text-emerald-400" /> Draft saved {when}
        </>
      )}
    </p>
  );
}
