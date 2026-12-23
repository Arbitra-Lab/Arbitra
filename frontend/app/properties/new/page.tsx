'use client';

import { useState } from 'react';
import Link from 'next/link';
import ProtectedRoute from '@/components/auth/ProtectedRoute';
import { PropertyVideosField } from '@/components/properties/PropertyVideosField';
import { apiClient } from '@/lib/api-client';
import type { PropertyVideo } from '@/lib/properties/videos';

interface ListingFormValues {
  title: string;
  description: string;
  price: string;
  currency: string;
  city: string;
  country: string;
  bedrooms: string;
  bathrooms: string;
}

const EMPTY_FORM: ListingFormValues = {
  title: '',
  description: '',
  price: '',
  currency: 'USD',
  city: '',
  country: '',
  bedrooms: '',
  bathrooms: '',
};

const inputClass =
  'mt-1 w-full rounded-lg border border-border-subtle bg-background px-3 py-2 text-foreground';

function optionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Create a property listing, including its video tours (#568). */
export default function NewPropertyPage() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [videos, setVideos] = useState<PropertyVideo[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdId, setCreatedId] = useState<string | null>(null);

  const set =
    (field: keyof ListingFormValues) =>
    (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) =>
      setForm((current) => ({ ...current, [field]: event.target.value }));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const price = Number(form.price);
    if (!form.title.trim()) {
      setError('Enter a title for the listing.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setError('Enter a monthly price greater than zero.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const { data } = await apiClient.post<{ id: string }>('/properties', {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        price,
        currency: form.currency,
        city: form.city.trim() || undefined,
        country: form.country.trim() || undefined,
        bedrooms: optionalNumber(form.bedrooms),
        bathrooms: optionalNumber(form.bathrooms),
        videos: videos.map((video, index) => ({
          url: video.url,
          provider: video.provider,
          category: video.category,
          title: video.title || undefined,
          durationSeconds: video.durationSeconds ?? undefined,
          storageKey: video.storageKey || undefined,
          thumbnailUrl: video.thumbnailUrl || undefined,
          sortOrder: index,
        })),
      });
      setCreatedId(data.id);
      setForm(EMPTY_FORM);
      setVideos([]);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The listing could not be saved. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ProtectedRoute>
      <main
        id="main-content"
        className="mx-auto min-h-screen max-w-3xl px-4 py-10 sm:px-6"
      >
        <header className="mb-8">
          <p className="text-sm font-semibold uppercase tracking-widest text-brand-accent">
            New listing
          </p>
          <h1 className="mt-2 text-3xl font-bold">List a property</h1>
          <p className="mt-3 text-text-muted">
            Describe the property and add video tours so renters can see it
            before visiting.
          </p>
        </header>

        {createdId && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-green-500/40 bg-surface p-4 text-sm"
          >
            Listing saved as a draft.{' '}
            <Link href="/properties" className="font-semibold text-brand-accent">
              Browse properties
            </Link>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-8 rounded-2xl border border-border-subtle bg-surface p-6"
        >
          <section className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-text-muted sm:col-span-2">
              Title
              <input
                required
                maxLength={200}
                value={form.title}
                onChange={set('title')}
                className={inputClass}
              />
            </label>
            <label className="text-sm text-text-muted sm:col-span-2">
              Description
              <textarea
                rows={4}
                value={form.description}
                onChange={set('description')}
                className={inputClass}
              />
            </label>
            <label className="text-sm text-text-muted">
              Monthly price
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={set('price')}
                className={inputClass}
              />
            </label>
            <label className="text-sm text-text-muted">
              Currency
              <select
                value={form.currency}
                onChange={set('currency')}
                className={inputClass}
              >
                <option value="USD">USD</option>
                <option value="USDC">USDC</option>
                <option value="XLM">XLM</option>
                <option value="NGN">NGN</option>
              </select>
            </label>
            <label className="text-sm text-text-muted">
              City
              <input
                value={form.city}
                onChange={set('city')}
                className={inputClass}
              />
            </label>
            <label className="text-sm text-text-muted">
              Country
              <input
                value={form.country}
                onChange={set('country')}
                className={inputClass}
              />
            </label>
            <label className="text-sm text-text-muted">
              Bedrooms
              <input
                type="number"
                min="0"
                value={form.bedrooms}
                onChange={set('bedrooms')}
                className={inputClass}
              />
            </label>
            <label className="text-sm text-text-muted">
              Bathrooms
              <input
                type="number"
                min="0"
                value={form.bathrooms}
                onChange={set('bathrooms')}
                className={inputClass}
              />
            </label>
          </section>

          <PropertyVideosField
            value={videos}
            onChange={setVideos}
            disabled={submitting}
          />

          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-brand-blue px-4 py-3 font-semibold text-white disabled:opacity-60"
          >
            {submitting ? 'Saving…' : 'Save listing'}
          </button>
        </form>
      </main>
    </ProtectedRoute>
  );
}
