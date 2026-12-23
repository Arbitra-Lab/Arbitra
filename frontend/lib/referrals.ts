/**
 * Referral link helpers: building shareable links, social share URLs and
 * recording shares/clicks for click-through analytics.
 */

import { apiClient } from '@/lib/api-client';

export type ReferralChannel =
  | 'link'
  | 'qr'
  | 'native'
  | 'email'
  | 'x'
  | 'facebook'
  | 'linkedin'
  | 'whatsapp'
  | 'telegram';

export const REFERRAL_CODE_PARAM = 'ref';
export const REFERRAL_CHANNEL_PARAM = 'ch';
/** Where the code from an opened referral link is kept until signup. */
export const REFERRAL_CODE_STORAGE_KEY = 'arbitra_referral_code';

const SHARE_MESSAGE =
  'Join me on Arbitra for secure, escrow-protected rental agreements.';

const KNOWN_CHANNELS: ReferralChannel[] = [
  'link',
  'qr',
  'native',
  'email',
  'x',
  'facebook',
  'linkedin',
  'whatsapp',
  'telegram',
];

export function isReferralChannel(value: unknown): value is ReferralChannel {
  return KNOWN_CHANNELS.includes(value as ReferralChannel);
}

/** The referral link for a code, tagged with the channel it is shared on. */
export function buildReferralLink(
  code: string,
  channel: ReferralChannel = 'link',
  origin: string = typeof window !== 'undefined' ? window.location.origin : '',
): string {
  const url = new URL('/', origin || 'https://arbitra.app');
  url.searchParams.set(REFERRAL_CODE_PARAM, code);
  if (channel !== 'link') url.searchParams.set(REFERRAL_CHANNEL_PARAM, channel);
  return url.toString();
}

export interface SocialShareTarget {
  channel: Exclude<ReferralChannel, 'link' | 'qr' | 'native'>;
  label: string;
  href: (link: string) => string;
}

export const SOCIAL_SHARE_TARGETS: SocialShareTarget[] = [
  {
    channel: 'x',
    label: 'X',
    href: (link) =>
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(SHARE_MESSAGE)}&url=${encodeURIComponent(link)}`,
  },
  {
    channel: 'facebook',
    label: 'Facebook',
    href: (link) =>
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`,
  },
  {
    channel: 'linkedin',
    label: 'LinkedIn',
    href: (link) =>
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`,
  },
  {
    channel: 'whatsapp',
    label: 'WhatsApp',
    href: (link) =>
      `https://wa.me/?text=${encodeURIComponent(`${SHARE_MESSAGE} ${link}`)}`,
  },
  {
    channel: 'telegram',
    label: 'Telegram',
    href: (link) =>
      `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(SHARE_MESSAGE)}`,
  },
  {
    channel: 'email',
    label: 'Email',
    href: (link) =>
      `mailto:?subject=${encodeURIComponent('Join me on Arbitra')}&body=${encodeURIComponent(`${SHARE_MESSAGE}\n\n${link}`)}`,
  },
];

export const REFERRAL_SHARE_MESSAGE = SHARE_MESSAGE;

/** Records that the signed-in user shared their link. Never throws. */
export async function recordReferralShare(
  channel: ReferralChannel,
): Promise<void> {
  try {
    await apiClient.post('/referrals/share', { channel }, { retries: 0 });
  } catch {
    // Analytics must never block sharing.
  }
}

/** Records that someone opened a referral link. Never throws. */
export async function recordReferralClick(
  code: string,
  channel: ReferralChannel,
): Promise<void> {
  try {
    await apiClient.post('/referrals/click', { code, channel }, { retries: 0 });
  } catch {
    // Analytics must never block the visitor.
  }
}
