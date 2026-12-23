'use client';

import { SettingsCard } from './SettingsCard';
import { PreferenceSwitch } from './PreferenceSwitch';
import {
  CHANNEL_LABELS,
  EVENT_TYPE_LABELS,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENT_TYPES,
  NOTIFICATION_URGENCIES,
  URGENCY_LABELS,
  isWithinQuietHours,
  setMatrixCell,
  type DigestFrequency,
  type GranularNotificationPreferences,
  type NotificationChannel,
  type NotificationEventType,
} from '@/lib/settings/notification-preferences';

interface NotificationMatrixPanelProps {
  value: GranularNotificationPreferences;
  disabled?: boolean;
  onChange: (next: GranularNotificationPreferences) => void;
}

const DIGEST_OPTIONS: Array<{
  value: DigestFrequency;
  label: string;
  hint: string;
}> = [
  { value: 'off', label: 'Off', hint: 'Send each email as it happens.' },
  {
    value: 'hourly',
    label: 'Hourly',
    hint: 'One email per hour grouping non-critical updates.',
  },
  {
    value: 'daily',
    label: 'Daily',
    hint: 'One email each morning grouping non-critical updates.',
  },
];

const inputClass =
  'rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white disabled:opacity-60';

/**
 * Granular notification settings (#569): a matrix of event type × channel ×
 * urgency, quiet hours for non-critical notifications and an email digest.
 */
export function NotificationMatrixPanel({
  value,
  disabled = false,
  onChange,
}: NotificationMatrixPanelProps) {
  const toggleRow = (
    event: NotificationEventType,
    channel: NotificationChannel,
  ) => {
    const allOn = NOTIFICATION_URGENCIES.every(
      (urgency) => value.matrix[event][channel][urgency],
    );
    let next = value;
    for (const urgency of NOTIFICATION_URGENCIES) {
      next = setMatrixCell(next, event, channel, urgency, !allOn);
    }
    onChange(next);
  };

  const quietActive = isWithinQuietHours(value.quietHours);

  return (
    <>
      <SettingsCard
        title="Notification Matrix"
        description="Choose which channels notify you for each event type and urgency level."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <caption className="sr-only">
              Notification preferences by event type, channel and urgency
            </caption>
            <thead>
              <tr className="text-left text-neutral-200/70">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Event
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Channel
                </th>
                {NOTIFICATION_URGENCIES.map((urgency) => (
                  <th
                    key={urgency}
                    scope="col"
                    className="px-2 py-2 text-center font-medium"
                  >
                    {URGENCY_LABELS[urgency]}
                  </th>
                ))}
                <th scope="col" className="px-2 py-2 text-center font-medium">
                  All
                </th>
              </tr>
            </thead>
            <tbody>
              {NOTIFICATION_EVENT_TYPES.map((event) =>
                NOTIFICATION_CHANNELS.map((channel, channelIndex) => {
                  const cells = value.matrix[event][channel];
                  const allOn = NOTIFICATION_URGENCIES.every(
                    (urgency) => cells[urgency],
                  );
                  return (
                    <tr
                      key={`${event}-${channel}`}
                      className={
                        channelIndex === 0 ? 'border-t border-white/10' : ''
                      }
                    >
                      {channelIndex === 0 && (
                        <th
                          scope="rowgroup"
                          rowSpan={NOTIFICATION_CHANNELS.length}
                          className="py-2 pr-3 align-top font-medium text-white"
                        >
                          {EVENT_TYPE_LABELS[event]}
                        </th>
                      )}
                      <th
                        scope="row"
                        className="py-2 pr-3 font-normal text-neutral-200/80"
                      >
                        {CHANNEL_LABELS[channel]}
                      </th>
                      {NOTIFICATION_URGENCIES.map((urgency) => (
                        <td key={urgency} className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${EVENT_TYPE_LABELS[event]} ${URGENCY_LABELS[urgency]} via ${CHANNEL_LABELS[channel]}`}
                            checked={cells[urgency]}
                            disabled={disabled}
                            onChange={(e) =>
                              onChange(
                                setMatrixCell(
                                  value,
                                  event,
                                  channel,
                                  urgency,
                                  e.target.checked,
                                ),
                              )
                            }
                            className="h-4 w-4 accent-brand-accent"
                          />
                        </td>
                      ))}
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleRow(event, channel)}
                          aria-label={`${allOn ? 'Turn off' : 'Turn on'} all ${EVENT_TYPE_LABELS[event]} ${CHANNEL_LABELS[channel]} notifications`}
                          className="rounded-md border border-white/10 px-2 py-0.5 text-xs text-neutral-200/80 hover:bg-white/10 disabled:opacity-60"
                        >
                          {allOn ? 'None' : 'All'}
                        </button>
                      </td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-neutral-200/50">
          Critical notifications always ignore quiet hours and digests, but you
          can still turn a channel off for them here.
        </p>
      </SettingsCard>

      <SettingsCard
        title="Quiet Hours"
        description="Hold non-critical notifications during a time window. They stay in your notification list."
      >
        <PreferenceSwitch
          id="quiet-hours-enabled"
          label="Enable quiet hours"
          description={
            value.quietHours.enabled && quietActive
              ? 'Quiet hours are active right now.'
              : undefined
          }
          checked={value.quietHours.enabled}
          disabled={disabled}
          onChange={(enabled) =>
            onChange({
              ...value,
              quietHours: { ...value.quietHours, enabled },
            })
          }
        />
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <label className="block text-sm text-neutral-200/80">
            From
            <input
              type="time"
              value={value.quietHours.start}
              disabled={disabled || !value.quietHours.enabled}
              onChange={(e) =>
                e.target.value &&
                onChange({
                  ...value,
                  quietHours: { ...value.quietHours, start: e.target.value },
                })
              }
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
          <label className="block text-sm text-neutral-200/80">
            Until
            <input
              type="time"
              value={value.quietHours.end}
              disabled={disabled || !value.quietHours.enabled}
              onChange={(e) =>
                e.target.value &&
                onChange({
                  ...value,
                  quietHours: { ...value.quietHours, end: e.target.value },
                })
              }
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
          <label className="block text-sm text-neutral-200/80">
            Time zone
            <input
              type="text"
              value={value.quietHours.timezone}
              readOnly
              aria-describedby="quiet-hours-timezone-hint"
              className={`mt-1 w-full ${inputClass}`}
            />
            <span
              id="quiet-hours-timezone-hint"
              className="mt-1 block text-xs text-neutral-200/50"
            >
              Taken from this device.
            </span>
          </label>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Email Digest"
        description="Group non-critical email notifications into a single message."
      >
        <fieldset disabled={disabled}>
          <legend className="sr-only">Digest frequency</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {DIGEST_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`cursor-pointer rounded-xl border px-4 py-3 text-sm ${
                  value.digest.frequency === option.value
                    ? 'border-brand-accent bg-white/10'
                    : 'border-white/10 bg-white/5'
                }`}
              >
                <input
                  type="radio"
                  name="digest-frequency"
                  value={option.value}
                  checked={value.digest.frequency === option.value}
                  onChange={() =>
                    onChange({ ...value, digest: { frequency: option.value } })
                  }
                  className="mr-2 accent-brand-accent"
                />
                <span className="font-medium text-white">{option.label}</span>
                <span className="mt-1 block text-xs text-neutral-200/60">
                  {option.hint}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </SettingsCard>
    </>
  );
}
