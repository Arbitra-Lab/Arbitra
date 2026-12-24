'use client';

import { useId, useRef, useState } from 'react';
import { storageApi } from '@/lib/api/storage';
import {
  ACCEPTED_VIDEO_TYPES,
  MAX_PROPERTY_VIDEOS,
  VIDEO_CATEGORY_LABELS,
  VIDEO_PROVIDER_LABELS,
  formatDuration,
  parseVideoLink,
  readVideoDuration,
  validateVideoFile,
  type PropertyVideo,
  type PropertyVideoCategory,
} from '@/lib/properties/videos';

interface PropertyVideosFieldProps {
  value: PropertyVideo[];
  onChange: (videos: PropertyVideo[]) => void;
  disabled?: boolean;
}

const CATEGORY_OPTIONS = Object.entries(VIDEO_CATEGORY_LABELS) as Array<
  [PropertyVideoCategory, string]
>;

const inputClass =
  'mt-1 w-full rounded-lg border border-border-subtle bg-background px-3 py-2 text-foreground disabled:opacity-60';

/**
 * Property form field for video tours (#568): paste a YouTube, Vimeo or
 * Matterport link, or upload a video file. Several videos can be added, each
 * with a type (tour, neighborhood, …), an optional title and its duration.
 */
export function PropertyVideosField({
  value,
  onChange,
  disabled = false,
}: PropertyVideosFieldProps) {
  const fieldId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'link' | 'upload'>('link');
  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PropertyVideoCategory>('tour');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);

  const full = value.length >= MAX_PROPERTY_VIDEOS;
  const busy = disabled || uploading;

  const append = (video: Omit<PropertyVideo, 'sortOrder'>) => {
    onChange([...value, { ...video, sortOrder: value.length }]);
    setTitle('');
    setLink('');
    setError('');
  };

  const addLink = () => {
    const parsed = parseVideoLink(link);
    if (!parsed) {
      setError('Paste a YouTube, Vimeo or Matterport link.');
      return;
    }
    if (value.some((video) => video.url === parsed.url)) {
      setError('This video has already been added.');
      return;
    }
    append({
      url: parsed.url,
      provider: parsed.provider,
      category,
      title: title.trim() || null,
    });
  };

  const uploadFile = async (file: File) => {
    const invalid = validateVideoFile(file);
    if (invalid) {
      setError(invalid);
      return;
    }
    setUploading(true);
    setError('');
    try {
      const [durationSeconds, upload] = await Promise.all([
        readVideoDuration(file),
        storageApi.getUploadUrl(file.name, file.size, file.type),
      ]);
      await storageApi.uploadToS3(upload.url, file);
      const url =
        upload.publicUrl ?? (await storageApi.getDownloadUrl(upload.key));
      append({
        url,
        provider: 'upload',
        category,
        title: title.trim() || file.name.replace(/\.[^.]+$/, ''),
        durationSeconds:
          durationSeconds != null ? Math.round(durationSeconds) : null,
        storageKey: upload.key,
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Upload failed: ${cause.message}`
          : 'Upload failed. Please try again.',
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const update = (index: number, patch: Partial<PropertyVideo>) =>
    onChange(
      value.map((video, i) => (i === index ? { ...video, ...patch } : video)),
    );

  const remove = (index: number) =>
    onChange(
      value
        .filter((_, i) => i !== index)
        .map((video, i) => ({ ...video, sortOrder: i })),
    );

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next.map((video, i) => ({ ...video, sortOrder: i })));
  };

  return (
    <fieldset className="space-y-4" disabled={disabled}>
      <legend className="font-semibold">Videos & virtual tours</legend>
      <p className="text-sm text-text-muted">
        Add up to {MAX_PROPERTY_VIDEOS} videos, for example a property tour and
        a neighborhood video. Upload MP4, WebM or MOV files, or paste a
        YouTube, Vimeo or Matterport link.
      </p>

      {value.length > 0 && (
        <ul className="space-y-3" aria-label="Added videos">
          {value.map((video, index) => (
            <li
              key={`${video.url}-${index}`}
              className="rounded-xl border border-border-subtle p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {video.title || VIDEO_CATEGORY_LABELS[video.category]}
                  </p>
                  <p className="text-xs text-text-muted">
                    {VIDEO_PROVIDER_LABELS[video.provider]}
                    {formatDuration(video.durationSeconds)
                      ? ` · ${formatDuration(video.durationSeconds)}`
                      : ''}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={busy || index === 0}
                    aria-label={`Move video ${index + 1} up`}
                    className="rounded-md border border-border-subtle px-2 py-1 text-xs disabled:opacity-40"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={busy || index === value.length - 1}
                    aria-label={`Move video ${index + 1} down`}
                    className="rounded-md border border-border-subtle px-2 py-1 text-xs disabled:opacity-40"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(index)}
                    disabled={busy}
                    aria-label={`Remove video ${index + 1}`}
                    className="rounded-md border border-red-400/40 px-2 py-1 text-xs text-red-400"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="text-xs text-text-muted">
                  Title
                  <input
                    type="text"
                    maxLength={120}
                    value={video.title ?? ''}
                    disabled={busy}
                    onChange={(e) =>
                      update(index, { title: e.target.value || null })
                    }
                    className={inputClass}
                  />
                </label>
                <label className="text-xs text-text-muted">
                  Type
                  <select
                    value={video.category}
                    disabled={busy}
                    onChange={(e) =>
                      update(index, {
                        category: e.target.value as PropertyVideoCategory,
                      })
                    }
                    className={inputClass}
                  >
                    {CATEGORY_OPTIONS.map(([option, label]) => (
                      <option key={option} value={option}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}

      {full ? (
        <p className="text-sm text-text-muted">
          You have added the maximum of {MAX_PROPERTY_VIDEOS} videos.
        </p>
      ) : (
        <div className="space-y-3 rounded-xl border border-dashed border-border-subtle p-4">
          <div
            role="group"
            aria-label="How to add a video"
            className="inline-flex rounded-lg border border-border-subtle p-1"
          >
            {(['link', 'upload'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={mode === option}
                onClick={() => {
                  setMode(option);
                  setError('');
                }}
                className={`rounded-md px-3 py-1 text-sm font-semibold ${
                  mode === option ? 'bg-brand-blue text-white' : ''
                }`}
              >
                {option === 'link' ? 'Paste link' : 'Upload file'}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-text-muted">
              Video type
              <select
                value={category}
                disabled={busy}
                onChange={(e) =>
                  setCategory(e.target.value as PropertyVideoCategory)
                }
                className={inputClass}
              >
                {CATEGORY_OPTIONS.map(([option, label]) => (
                  <option key={option} value={option}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-text-muted">
              Title (optional)
              <input
                type="text"
                maxLength={120}
                value={title}
                disabled={busy}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Living room walkthrough"
                className={inputClass}
              />
            </label>
          </div>

          {mode === 'link' ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label
                htmlFor={`${fieldId}-link`}
                className="flex-1 text-sm text-text-muted"
              >
                Video or tour link
                <input
                  id={`${fieldId}-link`}
                  type="url"
                  inputMode="url"
                  value={link}
                  disabled={busy}
                  onChange={(e) => setLink(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addLink();
                    }
                  }}
                  placeholder="https://www.youtube.com/watch?v=…"
                  className={inputClass}
                />
              </label>
              <button
                type="button"
                onClick={addLink}
                disabled={busy || !link.trim()}
                className="rounded-lg bg-brand-blue px-4 py-2 font-semibold text-white disabled:opacity-60"
              >
                Add video
              </button>
            </div>
          ) : (
            <label className="block text-sm text-text-muted">
              Video file (max 500 MB)
              <input
                ref={fileRef}
                type="file"
                accept={ACCEPTED_VIDEO_TYPES.join(',')}
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadFile(file);
                }}
                className={inputClass}
              />
            </label>
          )}

          {uploading && (
            <p role="status" className="text-sm text-text-muted">
              Uploading video…
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
