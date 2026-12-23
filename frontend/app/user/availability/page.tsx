'use client';

import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { AvailabilityCalendar } from '@/components/properties/AvailabilityCalendar';

interface OwnedProperty {
  id: string;
  title: string;
}

function normalizeProperties(raw: unknown): OwnedProperty[] {
  const list = Array.isArray(raw)
    ? raw
    : raw &&
        typeof raw === 'object' &&
        Array.isArray((raw as { data?: unknown }).data)
      ? (raw as { data: unknown[] }).data
      : [];
  return list.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string') return [];
    return [
      {
        id: row.id,
        title: typeof row.title === 'string' ? row.title : 'Untitled property',
      },
    ];
  });
}

/** Landlords block maintenance windows or recurring days on their listings (#572). */
export default function PropertyAvailabilityPage() {
  const [properties, setProperties] = useState<OwnedProperty[]>([]);
  const [propertyId, setPropertyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .get<unknown>('/properties/my-properties?limit=100', {
        signal: controller.signal,
      })
      .then(({ data }) => {
        const list = normalizeProperties(data);
        setProperties(list);
        setPropertyId((current) => current || list[0]?.id || '');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('We could not load your properties.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h2 className="flex items-center gap-2 text-2xl sm:text-3xl font-bold tracking-tight text-white">
          <CalendarDays className="text-brand-accent" />
          Property Availability
        </h2>
        <p className="text-neutral-200/60 mt-1">
          Block dates for maintenance or recurring days such as weekends.
          Renters see blocked dates as unavailable.
        </p>
      </div>

      <div className="bg-white/5 backdrop-blur-sm rounded-3xl shadow-xl border border-white/10 p-6 space-y-6">
        {loading ? (
          <p role="status" className="text-sm text-neutral-200/60">
            Loading your properties…
          </p>
        ) : error ? (
          <p role="alert" className="text-sm text-rose-400">
            {error}
          </p>
        ) : properties.length === 0 ? (
          <p className="text-sm text-neutral-200/60">
            You have no listed properties yet.
          </p>
        ) : (
          <>
            <label className="block max-w-md text-sm text-neutral-200/60">
              Property
              <select
                value={propertyId}
                onChange={(event) => setPropertyId(event.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white"
              >
                {properties.map((property) => (
                  <option key={property.id} value={property.id}>
                    {property.title}
                  </option>
                ))}
              </select>
            </label>
            {propertyId && (
              <AvailabilityCalendar propertyId={propertyId} editable />
            )}
          </>
        )}
      </div>
    </div>
  );
}
