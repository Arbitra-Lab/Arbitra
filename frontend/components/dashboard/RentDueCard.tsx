'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BellRing, Calendar, CreditCard, X } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { notify } from '@/components/ui/toast';
import {
  describePaymentMethod,
  normalizePaymentMethods,
  type PaymentMethod,
} from '@/lib/settings/payment-methods';
import {
  describeDue,
  getCountdown,
  getReminderSchedule,
  isValidPhone,
  normalizePhone,
  readAutoPaySettings,
  saveAutoPaySettings,
  type AutoPaySettings,
  type ReminderChannel,
} from '@/lib/rent/autopay';

export interface RentDueAgreement {
  id: string;
  property: string;
  monthlyRent: number;
  dueDate: Date;
}

interface RentDueCardProps {
  agreement: RentDueAgreement | null;
  tenantId?: string;
  tenantEmail?: string;
}

const INPUT_CLASS =
  'w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-brand-accent focus:ring-1 focus:ring-brand-accent/50';

/** Re-renders every minute so the countdown stays current. */
function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Next rent payment with a live countdown, the 7/3/1-day reminder schedule
 * and the tenant's auto-pay status (#575).
 */
export function RentDueCard({
  agreement,
  tenantId,
  tenantEmail,
}: RentDueCardProps) {
  const now = useNow();
  const [settings, setSettings] = useState<AutoPaySettings | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  const agreementId = agreement?.id;
  useEffect(() => {
    setSettings(agreementId ? readAutoPaySettings(agreementId) : null);
  }, [agreementId]);

  if (!agreement) {
    return (
      <div className="bg-white/5 backdrop-blur-sm rounded-3xl shadow-xl p-6 border border-white/10 flex flex-col justify-between">
        <div className="w-12 h-12 bg-white/5 text-rose-400 rounded-2xl flex items-center justify-center border border-white/5">
          <Calendar size={24} strokeWidth={1.5} />
        </div>
        <div className="mt-4">
          <p className="text-sm font-medium text-neutral-200/60 uppercase tracking-wider">
            Next Payment Due
          </p>
          <p className="text-sm text-neutral-200/60 mt-2">
            No upcoming rent payments.
          </p>
        </div>
      </div>
    );
  }

  const countdown = getCountdown(agreement.dueDate, now);
  const reminders = getReminderSchedule(agreement.dueDate, now);
  const autoPayOn = Boolean(settings?.enabled);

  const disableAutoPay = () => {
    if (!settings) return;
    const next = { ...settings, enabled: false };
    if (saveAutoPaySettings(next)) {
      setSettings(next);
      notify.success('Auto-pay turned off');
    } else {
      notify.error('Could not update auto-pay on this device');
    }
  };

  return (
    <div className="bg-white/5 backdrop-blur-sm rounded-3xl shadow-xl p-6 border border-white/10 flex flex-col justify-between group hover:border-white/20 transition-all duration-300">
      <div className="flex items-start justify-between">
        <div className="w-12 h-12 bg-white/5 text-rose-400 rounded-2xl flex items-center justify-center border border-white/5 group-hover:scale-110 transition-transform">
          <Calendar size={24} strokeWidth={1.5} />
        </div>
        <span
          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider border ${
            countdown.overdue
              ? 'text-rose-300 bg-rose-500/20 border-rose-500/40'
              : 'text-rose-400 bg-rose-500/10 border-rose-500/20'
          }`}
        >
          {describeDue(agreement.dueDate, now)}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-sm font-medium text-neutral-200/60 uppercase tracking-wider">
          Next Payment Due
        </p>
        <div className="flex items-baseline gap-2 mt-1">
          <h3 className="text-3xl font-bold tracking-tight text-white">
            ${agreement.monthlyRent.toLocaleString()}
          </h3>
          <span className="text-sm text-neutral-200/40">/mo</span>
        </div>
        <p className="text-sm text-neutral-200/60 mt-2 truncate">
          {agreement.property} · {formatDate(agreement.dueDate)}
        </p>

        <div
          className="mt-4 grid grid-cols-3 gap-2 text-center"
          aria-label="Time until rent is due"
          role="timer"
        >
          {(
            [
              ['Days', countdown.days],
              ['Hours', countdown.hours],
              ['Mins', countdown.minutes],
            ] as const
          ).map(([label, value]) => (
            <div
              key={label}
              className="rounded-xl border border-white/10 bg-slate-950/40 py-2"
            >
              <p className="text-lg font-bold text-white">{value}</p>
              <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-200/40">
                {label}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-4">
          <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-neutral-200/40">
            <BellRing size={12} /> Reminders
          </p>
          <ul
            className="mt-2 flex flex-wrap gap-2"
            aria-label="Reminder schedule"
          >
            {reminders.map((reminder) => (
              <li
                key={reminder.daysBefore}
                title={formatDate(reminder.date)}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                  reminder.sent
                    ? 'border-white/10 text-neutral-200/40 line-through'
                    : 'border-brand-accent/30 text-brand-accent'
                }`}
              >
                {reminder.daysBefore}d before
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/40 p-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-200/40">
              Auto-pay
            </p>
            <p
              className={`text-sm font-semibold truncate ${
                autoPayOn ? 'text-emerald-400' : 'text-neutral-200/60'
              }`}
            >
              {autoPayOn
                ? `On · ${settings?.paymentMethodLabel}`
                : 'Off — pay manually'}
            </p>
          </div>
          <div className="flex gap-2">
            {autoPayOn && (
              <button
                type="button"
                onClick={disableAutoPay}
                className="rounded-xl border border-white/10 px-3 py-1.5 text-xs font-bold text-neutral-200/70 hover:text-white"
              >
                Turn off
              </button>
            )}
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className="rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-3 py-1.5 text-xs font-bold text-brand-accent hover:bg-brand-accent/20"
            >
              {autoPayOn ? 'Change' : 'Set up auto-pay'}
            </button>
          </div>
        </div>
      </div>

      {setupOpen && (
        <AutoPaySetupDialog
          agreement={agreement}
          current={settings}
          tenantId={tenantId}
          tenantEmail={tenantEmail}
          onClose={() => setSetupOpen(false)}
          onSaved={(next) => {
            setSettings(next);
            setSetupOpen(false);
          }}
        />
      )}
    </div>
  );
}

interface AutoPaySetupDialogProps {
  agreement: RentDueAgreement;
  current: AutoPaySettings | null;
  tenantId?: string;
  tenantEmail?: string;
  onClose: () => void;
  onSaved: (settings: AutoPaySettings) => void;
}

/** Pick a saved payment method and reminder channels, then confirm. */
function AutoPaySetupDialog({
  agreement,
  current,
  tenantId,
  tenantEmail,
  onClose,
  onSaved,
}: AutoPaySetupDialogProps) {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [methodId, setMethodId] = useState(current?.paymentMethodId ?? '');
  const [channels, setChannels] = useState<ReminderChannel[]>(
    current?.reminderChannels ?? ['email'],
  );
  const [phone, setPhone] = useState(current?.phone ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const { data } = await apiClient.get<unknown>('/payment-methods');
      const list = normalizePaymentMethods(data);
      setMethods(list);
      setMethodId(
        (previous) =>
          previous || list.find((m) => m.isDefault)?.id || list[0]?.id || '',
      );
    } catch {
      setLoadError('We could not load your payment methods.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleChannel = (channel: ReminderChannel) =>
    setChannels((previous) =>
      previous.includes(channel)
        ? previous.filter((item) => item !== channel)
        : [...previous, channel],
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const method = methods.find((m) => m.id === methodId);
    if (!method) {
      setError('Choose a payment method.');
      return;
    }
    if (channels.includes('sms') && !isValidPhone(phone)) {
      setError(
        'Enter a valid phone number for SMS reminders, e.g. +15551234567.',
      );
      return;
    }
    if (!confirmed) {
      setError('Confirm that rent may be charged automatically.');
      return;
    }
    setError(null);
    setSaving(true);

    const next: AutoPaySettings = {
      agreementId: agreement.id,
      enabled: true,
      paymentMethodId: method.id,
      paymentMethodLabel: describePaymentMethod(method),
      reminderChannels: channels,
      phone: channels.includes('sms') ? normalizePhone(phone) : undefined,
      confirmedAt: new Date().toISOString(),
    };

    if (!saveAutoPaySettings(next)) {
      setSaving(false);
      setError('Auto-pay could not be saved on this device.');
      return;
    }

    // Schedule the 7/3/1-day email (and SMS) reminders for this due date.
    if (channels.length > 0 && tenantId && tenantEmail) {
      try {
        await apiClient.post('/rent/reminders', {
          agreementId: agreement.id,
          tenantId,
          tenantEmail,
          tenantPhone: next.phone,
          dueDate: agreement.dueDate.toISOString(),
          amount: agreement.monthlyRent,
        });
      } catch {
        notify.error('Auto-pay saved, but reminders could not be scheduled.');
      }
    }

    setSaving(false);
    notify.success('Auto-pay is on');
    onSaved(next);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close auto-pay setup"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/60"
      />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="autopay-title"
        onSubmit={submit}
        className="relative w-full max-w-md space-y-4 rounded-3xl border border-white/10 bg-slate-900 p-6 text-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="autopay-title" className="text-lg font-bold">
              Set up auto-pay
            </h2>
            <p className="mt-1 text-sm text-neutral-200/60">
              ${agreement.monthlyRent.toLocaleString()} will be charged on each
              due date for {agreement.property}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-neutral-200/60 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <fieldset>
          <legend className="mb-2 flex items-center gap-1 text-xs font-bold uppercase tracking-widest text-neutral-200/60">
            <CreditCard size={12} /> Payment method
          </legend>
          {loading ? (
            <p className="text-sm text-neutral-200/60">Loading…</p>
          ) : loadError ? (
            <p role="alert" className="text-sm text-rose-400">
              {loadError}{' '}
              <button
                type="button"
                onClick={() => void load()}
                className="font-semibold text-brand-accent"
              >
                Retry
              </button>
            </p>
          ) : methods.length === 0 ? (
            <p className="text-sm text-neutral-200/60">
              Add a payment method in Settings first.
            </p>
          ) : (
            <select
              aria-label="Payment method"
              value={methodId}
              onChange={(event) => setMethodId(event.target.value)}
              className={INPUT_CLASS}
            >
              {methods.map((method) => (
                <option key={method.id} value={method.id}>
                  {describePaymentMethod(method)}
                  {method.isDefault ? ' (default)' : ''}
                </option>
              ))}
            </select>
          )}
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-xs font-bold uppercase tracking-widest text-neutral-200/60">
            Reminders 7, 3 and 1 day before
          </legend>
          <div className="flex gap-4 text-sm">
            {(['email', 'sms'] as const).map((channel) => (
              <label key={channel} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={channels.includes(channel)}
                  onChange={() => toggleChannel(channel)}
                  className="accent-brand-accent"
                />
                {channel === 'email' ? 'Email' : 'SMS'}
              </label>
            ))}
          </div>
          {channels.includes('sms') && (
            <input
              type="tel"
              aria-label="Phone number for SMS reminders"
              placeholder="+15551234567"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className={`${INPUT_CLASS} mt-3`}
            />
          )}
        </fieldset>

        <label className="flex items-start gap-2 text-sm text-neutral-200/80">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-1 accent-brand-accent"
          />
          I authorise Arbitra to charge this payment method for rent on each
          due date until I turn auto-pay off.
        </label>

        {error && (
          <p role="alert" className="text-sm text-rose-400">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || loading || methods.length === 0}
            className="rounded-xl bg-brand-accent px-4 py-2 text-sm font-bold text-slate-900 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Confirm auto-pay'}
          </button>
        </div>
      </form>
    </div>
  );
}
