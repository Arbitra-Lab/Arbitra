'use client';

import { useEffect, useState } from 'react';
import { SettingsCard } from './SettingsCard';
import { PreferenceSwitch } from './PreferenceSwitch';
import { notify } from '@/components/ui/toast';
import {
  DEFAULT_HOSTING_PREFERENCES,
  describeHostingPreferences,
  MIN_LEASE_TERM_OPTIONS,
  readHostingPreferences,
  saveHostingPreferences,
  suggestListingDefaults,
  type HostingPreferences,
  type MinLeaseTermMonths,
} from '@/lib/hosting-preferences';

const RENTAL_MODE_LABELS: Record<string, string> = {
  long_term: 'Long term',
  short_term: 'Short term',
  hybrid: 'Hybrid',
};

/** Landlord hosting rules: shown in property results and suggested for new listings. */
export function HostingPreferencesPanel() {
  const [preferences, setPreferences] = useState<HostingPreferences>(
    DEFAULT_HOSTING_PREFERENCES,
  );
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setPreferences(readHostingPreferences());
  }, []);

  const update = (patch: Partial<HostingPreferences>) => {
    setPreferences((current) => ({ ...current, ...patch }));
    setDirty(true);
  };

  const save = () => {
    if (saveHostingPreferences(preferences)) {
      setPreferences(readHostingPreferences());
      setDirty(false);
      notify.success('Hosting preferences saved');
    } else {
      notify.error('Could not save: browser storage is unavailable.');
    }
  };

  const reset = () => {
    setPreferences({ ...DEFAULT_HOSTING_PREFERENCES });
    setDirty(true);
  };

  const summary = describeHostingPreferences(preferences);
  const suggested = suggestListingDefaults(preferences);

  return (
    <SettingsCard
      title="Hosting Preferences"
      description="Your hosting rules. Tenants see them in property results, and they are suggested when you create a new listing."
    >
      <div className="divide-y divide-white/10">
        <PreferenceSwitch
          id="hosting-accepts-pets"
          label="Accepts pets"
          description="Tenants with cats, dogs or other pets may apply."
          checked={preferences.acceptsPets}
          onChange={(acceptsPets) => update({ acceptsPets })}
        />

        <div className="flex items-start justify-between gap-4 py-3">
          <div>
            <label
              htmlFor="hosting-min-lease"
              className="block text-sm font-medium text-white"
            >
              Minimum lease term
            </label>
            <p className="mt-1 text-xs text-neutral-200/50">
              The shortest lease you will sign.
            </p>
          </div>
          <select
            id="hosting-min-lease"
            value={preferences.minLeaseTermMonths}
            onChange={(event) =>
              update({
                minLeaseTermMonths: Number(
                  event.target.value,
                ) as MinLeaseTermMonths,
              })
            }
            className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
          >
            {MIN_LEASE_TERM_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <PreferenceSwitch
          id="hosting-short-term"
          label="Short-term rentals"
          description="Offer stays shorter than a standard lease."
          checked={preferences.shortTermRentals}
          onChange={(shortTermRentals) => update({ shortTermRentals })}
        />
        <PreferenceSwitch
          id="hosting-corporate"
          label="Corporate housing"
          description="Rent to companies housing employees or contractors."
          checked={preferences.corporateHousing}
          onChange={(corporateHousing) => update({ corporateHousing })}
        />
        <PreferenceSwitch
          id="hosting-furnished"
          label="Furnished"
          description="Your properties are usually let furnished."
          checked={preferences.furnished}
          onChange={(furnished) => update({ furnished })}
        />
        <PreferenceSwitch
          id="hosting-smoking"
          label="Smoking allowed"
          checked={preferences.smokingAllowed}
          onChange={(smokingAllowed) => update({ smokingAllowed })}
        />
        <PreferenceSwitch
          id="hosting-subletting"
          label="Subletting allowed"
          description="Tenants may sublet with your approval."
          checked={preferences.sublettingAllowed}
          onChange={(sublettingAllowed) => update({ sublettingAllowed })}
        />
        <PreferenceSwitch
          id="hosting-instant-booking"
          label="Instant booking"
          description="Approve qualified tenants automatically."
          checked={preferences.instantBooking}
          onChange={(instantBooking) => update({ instantBooking })}
        />
      </div>

      <div className="mt-5 rounded-xl border border-white/10 bg-white/5 p-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-neutral-200/60">
          Shown to tenants
        </p>
        <ul
          className="mt-2 flex flex-wrap gap-2"
          aria-label="Hosting preferences summary"
        >
          {summary.map((label) => (
            <li
              key={label}
              className="rounded-full border border-brand-accent/30 bg-brand-accent/10 px-3 py-1 text-xs font-semibold text-brand-accent"
            >
              {label}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-neutral-200/60">
          Suggested for new listings
        </p>
        <p className="mt-2 text-sm text-neutral-200/70">
          {RENTAL_MODE_LABELS[suggested.rentalMode]} rental, minimum stay{' '}
          {suggested.minStayDays} day{suggested.minStayDays === 1 ? '' : 's'},{' '}
          {suggested.petsAllowed ? 'pets allowed' : 'no pets'}
          {suggested.isFurnished ? ', furnished' : ''}.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
        {preferences.updatedAt && !dirty && (
          <p className="mr-auto text-xs text-neutral-200/50">
            Last saved {new Date(preferences.updatedAt).toLocaleString()}
          </p>
        )}
        <button
          type="button"
          onClick={reset}
          className="rounded-lg border border-white/10 px-4 py-2 text-sm font-semibold text-white"
        >
          Reset to defaults
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!dirty}
          className="rounded-lg bg-brand-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          Save preferences
        </button>
      </div>
    </SettingsCard>
  );
}
