/**
 * Granular notification preferences (#569).
 *
 * Users choose, per event type, which channels may deliver a notification of
 * each urgency. Non-critical notifications can additionally be held during
 * quiet hours, and email delivery can be grouped into an hourly or daily
 * digest instead of being sent one by one.
 */

export const NOTIFICATION_EVENT_TYPES = [
  'payment',
  'dispute',
  'message',
  'escrow',
  'property',
  'system',
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export const NOTIFICATION_CHANNELS = ['email', 'sms', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_URGENCIES = [
  'critical',
  'high',
  'medium',
  'low',
] as const;
export type NotificationUrgency = (typeof NOTIFICATION_URGENCIES)[number];

export type DigestFrequency = 'off' | 'hourly' | 'daily';

export type ChannelUrgencyMatrix = Record<
  NotificationChannel,
  Record<NotificationUrgency, boolean>
>;

export type NotificationPreferenceMatrix = Record<
  NotificationEventType,
  ChannelUrgencyMatrix
>;

export interface QuietHoursPreferences {
  enabled: boolean;
  /** Local start time, `HH:MM` (24h). */
  start: string;
  /** Local end time, `HH:MM` (24h). May be earlier than start (overnight). */
  end: string;
  /** IANA time zone the window is expressed in. */
  timezone: string;
}

export interface DigestPreferences {
  frequency: DigestFrequency;
}

export interface GranularNotificationPreferences {
  matrix: NotificationPreferenceMatrix;
  quietHours: QuietHoursPreferences;
  digest: DigestPreferences;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function defaultChannelMatrix(): ChannelUrgencyMatrix {
  return {
    email: { critical: true, high: true, medium: true, low: false },
    sms: { critical: true, high: false, medium: false, low: false },
    push: { critical: true, high: true, medium: true, low: true },
  };
}

export function createDefaultGranularPreferences(): GranularNotificationPreferences {
  const matrix = {} as NotificationPreferenceMatrix;
  for (const event of NOTIFICATION_EVENT_TYPES) {
    matrix[event] = defaultChannelMatrix();
  }
  return {
    matrix,
    quietHours: {
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: 'UTC',
    },
    digest: { frequency: 'off' },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Merges stored (possibly partial or malformed) preferences over the defaults,
 * keeping only known keys and well-formed values.
 */
export function mergeGranularPreferences(
  input: unknown,
): GranularNotificationPreferences {
  const defaults = createDefaultGranularPreferences();
  if (!isRecord(input)) return defaults;

  const matrixInput = isRecord(input.matrix) ? input.matrix : {};
  for (const event of NOTIFICATION_EVENT_TYPES) {
    const eventInput = matrixInput[event];
    if (!isRecord(eventInput)) continue;
    for (const channel of NOTIFICATION_CHANNELS) {
      const channelInput = eventInput[channel];
      if (!isRecord(channelInput)) continue;
      for (const urgency of NOTIFICATION_URGENCIES) {
        const value = channelInput[urgency];
        if (typeof value === 'boolean') {
          defaults.matrix[event][channel][urgency] = value;
        }
      }
    }
  }

  if (isRecord(input.quietHours)) {
    const quiet = input.quietHours;
    if (typeof quiet.enabled === 'boolean') {
      defaults.quietHours.enabled = quiet.enabled;
    }
    if (typeof quiet.start === 'string' && TIME_PATTERN.test(quiet.start)) {
      defaults.quietHours.start = quiet.start;
    }
    if (typeof quiet.end === 'string' && TIME_PATTERN.test(quiet.end)) {
      defaults.quietHours.end = quiet.end;
    }
    if (
      typeof quiet.timezone === 'string' &&
      isValidTimeZone(quiet.timezone)
    ) {
      defaults.quietHours.timezone = quiet.timezone;
    }
  }

  if (isRecord(input.digest)) {
    const frequency = input.digest.frequency;
    if (
      frequency === 'off' ||
      frequency === 'hourly' ||
      frequency === 'daily'
    ) {
      defaults.digest.frequency = frequency;
    }
  }

  return defaults;
}

/** Maps a free-form notification `type` string to a preference event type. */
export function resolveEventType(
  type: string | null | undefined,
): NotificationEventType {
  const normalized = (type ?? '').toLowerCase();
  if (normalized.includes('dispute') || normalized.includes('arbitrat')) {
    return 'dispute';
  }
  if (normalized.includes('escrow')) return 'escrow';
  if (
    normalized.includes('payment') ||
    normalized.includes('rent') ||
    normalized.includes('payout') ||
    normalized.includes('refund')
  ) {
    return 'payment';
  }
  if (normalized.includes('message') || normalized.includes('chat')) {
    return 'message';
  }
  if (
    normalized.includes('property') ||
    normalized.includes('maintenance') ||
    normalized.includes('listing')
  ) {
    return 'property';
  }
  return 'system';
}

/**
 * Infers urgency from the notification type when the caller does not pass one
 * explicitly. Security alerts and failures are critical; deadlines are high.
 */
export function resolveUrgency(
  type: string | null | undefined,
): NotificationUrgency {
  const normalized = (type ?? '').toLowerCase();
  if (
    normalized.includes('critical') ||
    normalized.includes('security') ||
    normalized.includes('fraud') ||
    normalized.includes('failed') ||
    normalized.includes('emergency')
  ) {
    return 'critical';
  }
  if (
    normalized.includes('overdue') ||
    normalized.includes('deadline') ||
    normalized.includes('dispute') ||
    normalized.includes('urgent')
  ) {
    return 'high';
  }
  if (
    normalized.includes('digest') ||
    normalized.includes('summary') ||
    normalized.includes('promo') ||
    normalized.includes('tip')
  ) {
    return 'low';
  }
  return 'medium';
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function localMinutes(now: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(
    parts.find((part) => part.type === 'minute')?.value ?? 0,
  );
  return hour * 60 + minute;
}

/** True when `now` falls inside the user's quiet-hours window. */
export function isWithinQuietHours(
  quietHours: QuietHoursPreferences,
  now: Date = new Date(),
): boolean {
  if (!quietHours.enabled) return false;
  const start = toMinutes(quietHours.start);
  const end = toMinutes(quietHours.end);
  if (start === end) return false;

  let current: number;
  try {
    current = localMinutes(now, quietHours.timezone);
  } catch {
    current = now.getUTCHours() * 60 + now.getUTCMinutes();
  }

  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

export type DeliveryDecision = 'send' | 'digest' | 'suppress';

/**
 * Decides what to do with a notification on one channel:
 * - `suppress` when the matrix turns that event/channel/urgency off, or when
 *   quiet hours hold a non-critical notification (it stays in the in-app
 *   notification list, it is just not pushed);
 * - `digest` when it is a non-critical email and the user wants a digest;
 * - `send` otherwise. Critical notifications always bypass quiet hours and
 *   digests (but still respect an explicit matrix opt-out).
 */
export function decideDelivery(
  preferences: GranularNotificationPreferences,
  event: NotificationEventType,
  channel: NotificationChannel,
  urgency: NotificationUrgency,
  now: Date = new Date(),
): DeliveryDecision {
  if (!preferences.matrix[event][channel][urgency]) return 'suppress';
  if (urgency === 'critical') return 'send';
  if (channel === 'email' && preferences.digest.frequency !== 'off') {
    return 'digest';
  }
  if (isWithinQuietHours(preferences.quietHours, now)) return 'suppress';
  return 'send';
}
