'use client';

import { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, History, Star, UserRound } from 'lucide-react';
import { useTranslation } from '@/lib/i18n';
import {
  searchContacts,
  useContactsStore,
  type Contact,
} from '@/lib/contacts';
import { useContacts } from './useContacts';

const SUGGESTION_LIMIT = 5;
const RESULT_LIMIT = 8;

interface PartyPickerProps {
  label: string;
  /** The party's wallet address (free text is still accepted). */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputClassName?: string;
}

interface Section {
  key: 'favorites' | 'suggested' | 'results';
  contacts: Contact[];
}

/**
 * Party field with contact suggestions (#580): favorites and recent/frequent
 * contacts are listed first, typing autocompletes by name, email or address,
 * and each contact can show the past agreements shared with them.
 */
export function PartyPicker({
  label,
  value,
  onChange,
  placeholder,
  inputClassName = '',
}: PartyPickerProps) {
  const { t, locale } = useTranslation();
  const contacts = useContacts();
  const favorites = useContactsStore((state) => state.favorites);
  const toggleFavorite = useContactsStore((state) => state.toggleFavorite);
  const recordUsage = useContactsStore((state) => state.recordUsage);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const baseId = useId();
  const inputId = `${baseId}-input`;
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const selected = contacts.find(
    (contact) => contact.walletAddress === value.trim(),
  );

  const sections = useMemo<Section[]>(() => {
    const query = value.trim();
    // An empty field, or one already holding a contact, shows suggestions.
    if (!query || selected) {
      const favoriteSet = new Set(favorites);
      return [
        {
          key: 'favorites' as const,
          contacts: contacts.filter((contact) => favoriteSet.has(contact.id)),
        },
        {
          key: 'suggested' as const,
          contacts: contacts
            .filter((contact) => !favoriteSet.has(contact.id))
            .slice(0, SUGGESTION_LIMIT),
        },
      ].filter((section) => section.contacts.length > 0);
    }
    return [
      {
        key: 'results' as const,
        contacts: searchContacts(contacts, query).slice(0, RESULT_LIMIT),
      },
    ];
  }, [contacts, favorites, selected, value]);

  const options = sections.flatMap((section) => section.contacts);
  const indexById = new Map(options.map((contact, i) => [contact.id, i]));
  const showList = open && (options.length > 0 || value.trim() !== '');

  const choose = (contact: Contact) => {
    onChange(contact.walletAddress);
    recordUsage(contact.id);
    setOpen(false);
    setActiveIndex(-1);
    setHistoryFor(null);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      if (options.length) setActiveIndex((i) => (i + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (options.length) {
        setActiveIndex((i) => (i <= 0 ? options.length - 1 : i - 1));
      }
    } else if (event.key === 'Enter' && open && options[activeIndex]) {
      event.preventDefault();
      choose(options[activeIndex]);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  const formatDate = (date: string) => {
    const parsed = new Date(date);
    return Number.isNaN(parsed.getTime())
      ? date
      : parsed.toLocaleDateString(locale, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });
  };

  return (
    <div className="relative block text-sm">
      <label htmlFor={inputId} className="text-white/70">
        {label}
      </label>
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listboxId}
        aria-activedescendant={
          showList && activeIndex >= 0 ? optionId(activeIndex) : undefined
        }
        autoComplete="off"
        className={inputClassName}
        value={value}
        placeholder={placeholder ?? t('contacts.searchPlaceholder')}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {selected && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-emerald-300/80">
          <UserRound size={12} aria-hidden />
          {selected.name}
          {selected.email ? ` · ${selected.email}` : ''}
        </p>
      )}

      {showList && (
        <div
          // Keep focus in the input while clicking inside the list.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-white/10 bg-slate-900 shadow-xl"
        >
          <ul
            id={listboxId}
            role="listbox"
            aria-label={t('contacts.results')}
          >
            {options.length === 0 && (
              <li className="px-3 py-3 text-xs text-white/50">
                {t('contacts.noMatches')}
              </li>
            )}
            {sections.map((section) => (
              <li key={section.key} role="presentation">
                <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-widest text-white/40">
                  {t(`contacts.${section.key}`)}
                </p>
                <ul role="group">
                  {section.contacts.map((contact) => {
                    const index = indexById.get(contact.id) ?? -1;
                    const isFavorite = favorites.includes(contact.id);
                    const isActive = index === activeIndex;
                    const historyOpen = historyFor === contact.id;
                    return (
                      <li
                        key={contact.id}
                        id={optionId(index)}
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveIndex(index)}
                        className={`px-3 py-2 ${isActive ? 'bg-white/10' : ''}`}
                      >
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => toggleFavorite(contact.id)}
                            aria-pressed={isFavorite}
                            aria-label={
                              isFavorite
                                ? t('contacts.removeFavorite')
                                : t('contacts.addFavorite')
                            }
                            title={
                              isFavorite
                                ? t('contacts.removeFavorite')
                                : t('contacts.addFavorite')
                            }
                            className="mt-0.5 rounded p-0.5 hover:bg-white/10"
                          >
                            <Star
                              size={14}
                              className={
                                isFavorite
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-white/40'
                              }
                            />
                          </button>
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => choose(contact)}
                            className="min-w-0 flex-1 text-start"
                          >
                            <span className="block truncate font-medium text-white">
                              {contact.name}
                            </span>
                            <span className="block truncate text-xs text-white/50">
                              {contact.email ?? contact.walletAddress}
                            </span>
                            <span className="block text-[11px] text-white/40">
                              {t('contacts.agreementCount', {
                                count: contact.agreements.length,
                              })}{' '}
                              ·{' '}
                              {t('contacts.lastAgreement', {
                                date: formatDate(contact.lastInteraction),
                              })}
                            </span>
                          </button>
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() =>
                              setHistoryFor(historyOpen ? null : contact.id)
                            }
                            aria-expanded={historyOpen}
                            aria-label={
                              historyOpen
                                ? t('contacts.hideHistory')
                                : t('contacts.showHistory')
                            }
                            title={
                              historyOpen
                                ? t('contacts.hideHistory')
                                : t('contacts.showHistory')
                            }
                            className="mt-0.5 flex items-center gap-0.5 rounded p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
                          >
                            <History size={14} />
                            {historyOpen ? (
                              <ChevronUp size={12} />
                            ) : (
                              <ChevronDown size={12} />
                            )}
                          </button>
                        </div>
                        {historyOpen && (
                          <ul className="mt-2 space-y-1 border-s border-white/10 ps-3">
                            {contact.agreements.map((agreement) => (
                              <li
                                key={`${agreement.id}-${agreement.role}`}
                                className="text-xs text-white/60"
                              >
                                <span className="font-mono text-white/80">
                                  {agreement.id}
                                </span>{' '}
                                · {agreement.title} ·{' '}
                                <span className="capitalize">
                                  {agreement.role}
                                </span>{' '}
                                · {agreement.status.toLowerCase()} ·{' '}
                                {formatDate(agreement.date)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
