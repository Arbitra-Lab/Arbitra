'use client';

import { useState } from 'react';
import {
  VIDEO_CATEGORY_LABELS,
  VIDEO_PROVIDER_LABELS,
  embedUrlFor,
  formatDuration,
  type PropertyVideo,
} from '@/lib/properties/videos';

interface PropertyVideoPlayerProps {
  video: PropertyVideo;
  onDuration?: (seconds: number) => void;
}

/** Plays one listing video: native for uploads, iframe for embeds. */
export function PropertyVideoPlayer({
  video,
  onDuration,
}: PropertyVideoPlayerProps) {
  const embedUrl = embedUrlFor(video);
  const label = video.title || VIDEO_CATEGORY_LABELS[video.category];

  if (video.provider === 'upload') {
    return (
      <video
        key={video.url}
        controls
        preload="metadata"
        playsInline
        poster={video.thumbnailUrl ?? undefined}
        aria-label={label}
        onLoadedMetadata={(event) => {
          const duration = event.currentTarget.duration;
          if (Number.isFinite(duration)) onDuration?.(duration);
        }}
        className="aspect-video w-full rounded-xl bg-black"
      >
        <source src={video.url} />
        Your browser can’t play this video.
      </video>
    );
  }

  if (!embedUrl) {
    return (
      <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-surface-raised p-4 text-center text-sm text-text-muted">
        This video can’t be embedded.{' '}
        <a
          href={video.url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-1 font-semibold text-brand-accent"
        >
          Open it in a new tab
        </a>
      </div>
    );
  }

  return (
    <iframe
      key={embedUrl}
      src={embedUrl}
      title={label}
      loading="lazy"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; xr-spatial-tracking"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      className="aspect-video w-full rounded-xl border-0 bg-black"
    />
  );
}

/** Category, provider and duration badges for one video. */
export function PropertyVideoMeta({
  video,
  durationSeconds,
}: {
  video: PropertyVideo;
  durationSeconds?: number | null;
}) {
  const duration = formatDuration(durationSeconds ?? video.durationSeconds);
  return (
    <dl className="flex flex-wrap gap-2 text-xs text-text-muted">
      <div className="rounded-full border border-border-subtle px-2.5 py-0.5">
        <dt className="sr-only">Type</dt>
        <dd>{VIDEO_CATEGORY_LABELS[video.category]}</dd>
      </div>
      <div className="rounded-full border border-border-subtle px-2.5 py-0.5">
        <dt className="sr-only">Source</dt>
        <dd>{VIDEO_PROVIDER_LABELS[video.provider]}</dd>
      </div>
      {duration && (
        <div className="rounded-full border border-border-subtle px-2.5 py-0.5">
          <dt className="sr-only">Duration</dt>
          <dd>{duration}</dd>
        </div>
      )}
    </dl>
  );
}

/**
 * Video tours of a listing (#568): one player plus a selectable list of all
 * videos (tour, neighborhood, …) with their metadata. Give it a `key` per
 * listing so the selection resets when another listing opens.
 */
export function PropertyVideos({ videos }: { videos: PropertyVideo[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [durations, setDurations] = useState<Record<string, number>>({});

  if (videos.length === 0) return null;
  const active = videos[Math.min(activeIndex, videos.length - 1)];

  return (
    <section aria-labelledby="property-videos-heading" className="mt-5">
      <h3 id="property-videos-heading" className="mb-2 font-semibold">
        Video tours
      </h3>
      <PropertyVideoPlayer
        video={active}
        onDuration={(seconds) =>
          setDurations((current) =>
            current[active.url] === seconds
              ? current
              : { ...current, [active.url]: seconds },
          )
        }
      />
      <div className="mt-2">
        <p className="text-sm font-medium">
          {active.title || VIDEO_CATEGORY_LABELS[active.category]}
        </p>
        <div className="mt-1">
          <PropertyVideoMeta
            video={active}
            durationSeconds={durations[active.url]}
          />
        </div>
      </div>

      {videos.length > 1 && (
        <ul className="mt-3 space-y-2" aria-label="All videos">
          {videos.map((video, index) => {
            const selected = video === active;
            const duration = formatDuration(
              durations[video.url] ?? video.durationSeconds,
            );
            return (
              <li key={`${video.url}-${index}`}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveIndex(index)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm ${
                    selected
                      ? 'border-brand-accent bg-surface-raised'
                      : 'border-border-subtle'
                  }`}
                >
                  <span>
                    <span className="block font-medium">
                      {video.title || VIDEO_CATEGORY_LABELS[video.category]}
                    </span>
                    <span className="block text-xs text-text-muted">
                      {VIDEO_CATEGORY_LABELS[video.category]} ·{' '}
                      {VIDEO_PROVIDER_LABELS[video.provider]}
                    </span>
                  </span>
                  {duration && (
                    <span className="text-xs text-text-muted">{duration}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
