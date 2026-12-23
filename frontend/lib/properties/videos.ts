/**
 * Property video tours (#568): uploaded files, YouTube/Vimeo embeds and
 * Matterport virtual tours. Mirrors PropertyVideo in the backend entity.
 */

export type PropertyVideoProvider =
  | 'upload'
  | 'youtube'
  | 'vimeo'
  | 'matterport';

export type PropertyVideoCategory =
  | 'tour'
  | 'neighborhood'
  | 'walkthrough'
  | 'amenities'
  | 'other';

export interface PropertyVideo {
  url: string;
  provider: PropertyVideoProvider;
  category: PropertyVideoCategory;
  title?: string | null;
  durationSeconds?: number | null;
  storageKey?: string | null;
  thumbnailUrl?: string | null;
  sortOrder?: number;
}

export const MAX_PROPERTY_VIDEOS = 10;
/** 500 MB upload cap for listing videos. */
export const MAX_VIDEO_UPLOAD_BYTES = 500 * 1024 * 1024;
export const ACCEPTED_VIDEO_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
];

export const VIDEO_CATEGORY_LABELS: Record<PropertyVideoCategory, string> = {
  tour: 'Property tour',
  neighborhood: 'Neighborhood',
  walkthrough: 'Walkthrough',
  amenities: 'Amenities',
  other: 'Other',
};

export const VIDEO_PROVIDER_LABELS: Record<PropertyVideoProvider, string> = {
  upload: 'Uploaded video',
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  matterport: 'Matterport 3D tour',
};

export interface ParsedVideoLink {
  provider: Exclude<PropertyVideoProvider, 'upload'>;
  /** Normalised https URL to store. */
  url: string;
  /** URL safe to put in an iframe `src`. */
  embedUrl: string;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d+$/;
const MATTERPORT_ID = /^[A-Za-z0-9]{6,}$/;

function safeUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^www\.|^m\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = url.pathname.slice(1).split('/')[0];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const match = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/);
      id = match?.[1] ?? null;
    }
  }
  return id && YOUTUBE_ID.test(id) ? id : null;
}

function vimeoId(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, '');
  if (host !== 'vimeo.com' && host !== 'player.vimeo.com') return null;
  const segments = url.pathname.split('/').filter(Boolean);
  const id = segments.find((segment) => VIMEO_ID.test(segment));
  return id ?? null;
}

function matterportId(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, '');
  if (host !== 'my.matterport.com' && host !== 'matterport.com') return null;
  const id = url.searchParams.get('m');
  return id && MATTERPORT_ID.test(id) ? id : null;
}

/**
 * Recognises YouTube, Vimeo and Matterport links and returns their embed URL,
 * or null for anything else (only these hosts are ever embedded).
 */
export function parseVideoLink(raw: string): ParsedVideoLink | null {
  const url = safeUrl(raw);
  if (!url) return null;

  const yt = youtubeId(url);
  if (yt) {
    return {
      provider: 'youtube',
      url: `https://www.youtube.com/watch?v=${yt}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt}?rel=0`,
    };
  }

  const vm = vimeoId(url);
  if (vm) {
    return {
      provider: 'vimeo',
      url: `https://vimeo.com/${vm}`,
      embedUrl: `https://player.vimeo.com/video/${vm}`,
    };
  }

  const mp = matterportId(url);
  if (mp) {
    const tour = `https://my.matterport.com/show/?m=${mp}`;
    return { provider: 'matterport', url: tour, embedUrl: `${tour}&play=0` };
  }

  return null;
}

/** Embed URL for a stored video, or null when it should play natively. */
export function embedUrlFor(video: PropertyVideo): string | null {
  if (video.provider === 'upload') return null;
  return parseVideoLink(video.url)?.embedUrl ?? null;
}

/** `95` → `1:35`, `3725` → `1:02:05`. */
export function formatDuration(
  seconds: number | null | undefined,
): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Validates a file chosen for upload; returns an error message or null. */
export function validateVideoFile(file: File): string | null {
  if (!ACCEPTED_VIDEO_TYPES.includes(file.type)) {
    return 'Upload an MP4, WebM or MOV video.';
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    return 'Videos can be at most 500 MB.';
  }
  return null;
}

/** Reads a local video's duration (seconds) from its metadata. */
export function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(null);
    const element = document.createElement('video');
    const objectUrl = URL.createObjectURL(file);
    const done = (value: number | null) => {
      URL.revokeObjectURL(objectUrl);
      resolve(value);
    };
    element.preload = 'metadata';
    element.onloadedmetadata = () =>
      done(Number.isFinite(element.duration) ? element.duration : null);
    element.onerror = () => done(null);
    element.src = objectUrl;
  });
}

/** Keeps only well-formed videos from an API payload, in display order. */
export function normalizePropertyVideos(input: unknown): PropertyVideo[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter(
      (item): item is PropertyVideo =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as PropertyVideo).url === 'string' &&
        typeof (item as PropertyVideo).provider === 'string',
    )
    .map((item) => ({
      ...item,
      category:
        item.category in VIDEO_CATEGORY_LABELS ? item.category : 'other',
    }))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

/**
 * All videos of a listing: the `videos` list plus the older single
 * `videoUrl` / `virtualTourUrl` fields when they hold an embeddable link.
 */
export function collectPropertyVideos(property: {
  videos?: unknown;
  videoUrl?: string | null;
  virtualTourUrl?: string | null;
}): PropertyVideo[] {
  const videos = normalizePropertyVideos(property.videos);
  const known = new Set(videos.map((video) => video.url));
  const legacy: Array<[string | null | undefined, PropertyVideoCategory]> = [
    [property.virtualTourUrl, 'tour'],
    [property.videoUrl, 'walkthrough'],
  ];
  for (const [raw, category] of legacy) {
    const parsed = raw ? parseVideoLink(raw) : null;
    if (parsed && !known.has(parsed.url)) {
      known.add(parsed.url);
      videos.push({
        url: parsed.url,
        provider: parsed.provider,
        category,
        sortOrder: videos.length,
      });
    }
  }
  return videos;
}
