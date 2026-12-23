'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { MultilingualDescriptionEditor } from '@/components/properties/MultilingualDescriptionEditor';
import type { LocalizedDescriptions } from '@/lib/properties/descriptions';

interface EditableProperty {
  id: string;
  title?: string;
  description?: string | null;
  descriptions?: LocalizedDescriptions | null;
}

export default function PropertyDescriptionEditPage() {
  const params = useParams();
  const propertyId = String(params.id ?? '');
  const [property, setProperty] = useState<EditableProperty | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .get<{ data?: EditableProperty } | EditableProperty>(
        `/properties/${encodeURIComponent(propertyId)}`,
        { signal: controller.signal },
      )
      .then(({ data }) => {
        const record =
          (data as { data?: EditableProperty }).data ??
          (data as EditableProperty);
        setProperty(record && typeof record === 'object' ? record : null);
      })
      .catch(() => {
        // Start with an empty editor; drafts are restored from this device.
        if (!controller.signal.aborted) setProperty(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [propertyId]);

  const initialDescriptions: LocalizedDescriptions = {
    ...(property?.description ? { en: property.description } : {}),
    ...(property?.descriptions ?? {}),
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <Link
        href="/user"
        className="inline-flex items-center gap-2 text-sm font-bold text-brand-accent hover:text-white transition-colors"
      >
        <ArrowLeft size={16} />
        Back to dashboard
      </Link>

      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-neutral-200/60">
          Edit listing
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
          {property?.title || `Property ${propertyId}`}
        </h1>
      </header>

      {loading ? (
        <div
          role="status"
          className="flex items-center justify-center gap-3 rounded-3xl border border-white/10 bg-white/5 p-10"
        >
          <Loader2 className="h-6 w-6 animate-spin text-brand-accent" />
          <span className="text-neutral-200/60">Loading property…</span>
        </div>
      ) : (
        <MultilingualDescriptionEditor
          key={propertyId}
          propertyId={propertyId}
          initialDescriptions={initialDescriptions}
        />
      )}
    </div>
  );
}
