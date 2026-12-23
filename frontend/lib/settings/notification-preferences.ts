/**
 * Granular notification preferences (#569): event type × channel × urgency,
 * quiet hours for non-critical notifications and an email digest option.
 * Mirrors backend/src/modules/notifications/notification-preferences.util.ts.
 */

import { THEME_STORAGE_KEY } from '@/lib/theme';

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

export const EVENT_TYPE_LABELS: Record<NotificationEventType, string> = {
  payment: 'Payments',
  dispute: 'Disputes',
  message: 'Messages',
  escrow: 'Escrow',
  property: 'Properties',
  system: 'Account & system',
};

export const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  email: 'Email',
  sms: 'SMS',
  push: 'Push',
};

export const URGENCY_LABELS: Record<NotificationUrgency, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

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
  start: string;
  end: string;
  timezone: string;
}

export interface GranularNotificationPreferences {
  matrix: NotificationPreferenceMatrix;
  quietHours: QuietHoursPreferences;
  digest: { frequency: DigestFrequency };
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function defaultChannelMatrix(): ChannelUrgencyMatrix {
  return {
    email: { critical: true, high: true, medium: true, low: false },
    sms: { critical: true, high: false, medium: false, low: false },
    push: { critical: true, high: true, medium: true, low: true },
  };
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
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
      timezone: browserTimeZone(),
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

/** Defaults overlaid with any well-formed values from `input`. */
export function normalizeGranularPreferences(
  input: unknown,
): GranularNotificationPreferences {
  const result = createDefaultGranularPreferences();
  if (!isRecord(input)) return result;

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
          result.matrix[event][channel][urgency] = value;
        }
      }
    }
  }

  if (isRecord(input.quietHours)) {
    const quiet = input.quietHours;
    if (typeof quiet.enabled === 'boolean') {
      result.quietHours.enabled = quiet.enabled;
    }
    if (typeof quiet.start === 'string' && TIME_PATTERN.test(quiet.start)) {
      result.quietHours.start = quiet.start;
    }
    if (typeof quiet.end === 'string' && TIME_PATTERN.test(quiet.end)) {
      result.quietHours.end = quiet.end;
    }
    if (
      typeof quiet.timezone === 'string' &&
      isValidTimeZone(quiet.timezone)
    ) {
      result.quietHours.timezone = quiet.timezone;
    }
  }

  if (isRecord(input.digest)) {
    const frequency = input.digest.frequency;
    if (
      frequency === 'off' ||
      frequency === 'hourly' ||
      frequency === 'daily'
    ) {
      result.digest.frequency = frequency;
    }
  }

  return result;
}

/** Immutable update of one matrix cell. */
export function setMatrixCell(
  preferences: GranularNotificationPreferences,
  event: NotificationEventType,
  channel: NotificationChannel,
  urgency: NotificationUrgency,
  value: boolean,
): GranularNotificationPreferences {
  return {
    ...preferences,
    matrix: {
      ...preferences.matrix,
      [event]: {
        ...preferences.matrix[event],
        [channel]: {
          ...preferences.matrix[event][channel],
          [urgency]: value,
        },
      },
    },
  };
}

/** Maps a free-form notification `type` to a preference event type. */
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

/** Infers urgency from the notification type when none is supplied. */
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

/** True when `now` falls inside the quiet-hours window (handles overnight). */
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
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: quietHours.timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    current = hour * 60 + minute;
  } catch {
    current = now.getHours() * 60 + now.getMinutes();
  }

  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

/**
 * Whether a realtime (push / in-app alert) notification should interrupt the
 * user now. Critical notifications ignore quiet hours.
 */
export function shouldAlertRealtime(
  preferences: GranularNotificationPreferences,
  type: string | null | undefined,
  urgency: NotificationUrgency = resolveUrgency(type),
  now: Date = new Date(),
): boolean {
  const event = resolveEventType(type);
  if (!preferences.matrix[event].push[urgency]) return false;
  if (urgency === 'critical') return true;
  return !isWithinQuietHours(preferences.quietHours, now);
}

/** Granular preferences saved by the settings page, or the defaults. */
export function readStoredGranularPreferences(): GranularNotificationPreferences {
  if (typeof window === 'undefined') return createDefaultGranularPreferences();
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as { notifications?: { granular?: unknown } })
      : null;
    return normalizeGranularPreferences(parsed?.notifications?.granular);
  } catch {
    return createDefaultGranularPreferences();
  }
}
