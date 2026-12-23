'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { AlertTriangle, CheckCircle2, Hourglass, Scale } from 'lucide-react';
import {
  ESCALATION_TIERS,
  TIER_DESCRIPTIONS,
  TIER_LABELS,
  TIER_NEXT_STEPS,
  getTierDeadline,
  getTierTimeRemaining,
  type DisputeEscalation,
} from '@/lib/dispute-escalation';

interface DisputeEscalationStatusProps {
  escalation: DisputeEscalation;
  className?: string;
}

/**
 * Visual escalation status for a dispute: the tier stepper, a progress bar
 * for time used in the current tier, the countdown, a timeline of when each
 * tier was entered and the required next steps.
 */
export function DisputeEscalationStatus({
  escalation,
  className = '',
}: DisputeEscalationStatusProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const { currentTier, history } = escalation;
  const currentEntry = currentTier
    ? history.find((entry) => entry.tier === currentTier)
    : undefined;
  const reachedTiers = new Set(history.map((entry) => entry.tier));
  const remaining = currentEntry
    ? getTierTimeRemaining(currentEntry, now)
    : null;
  const nextSteps =
    escalation.nextSteps && escalation.nextSteps.length
      ? escalation.nextSteps
      : currentTier
        ? TIER_NEXT_STEPS[currentTier]
        : [];

  return (
    <section
      aria-labelledby="dispute-escalation-heading"
      className={`bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-6 space-y-6 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h2
            id="dispute-escalation-heading"
            className="text-base font-bold text-white flex items-center gap-2"
          >
            <Scale size={18} className="text-brand-accent" /> Escalation status
          </h2>
          <p className="text-sm text-neutral-200/60 mt-1">
            {currentTier
              ? TIER_DESCRIPTIONS[currentTier]
              : 'This dispute is closed. No further escalation is possible.'}
          </p>
        </div>

        {remaining && currentTier && (
          <div
            role="timer"
            aria-live="polite"
            className={`shrink-0 rounded-2xl border px-5 py-3 text-right ${
              remaining.overdue
                ? 'border-red-500/30 bg-red-500/10'
                : 'border-brand-accent/30 bg-brand-accent/10'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-200/60">
              Time remaining in {TIER_LABELS[currentTier]}
            </p>
            <p
              className={`text-2xl font-black ${
                remaining.overdue ? 'text-red-400' : 'text-brand-accent'
              }`}
            >
              {remaining.label}
            </p>
            {currentEntry && (
              <p className="text-xs text-neutral-200/50">
                Deadline{' '}
                {format(getTierDeadline(currentEntry), 'MMM d, yyyy · h:mm a')}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Tier stepper */}
      <ol className="grid grid-cols-3 gap-2" aria-label="Escalation tiers">
        {ESCALATION_TIERS.map((tier, index) => {
          const isCurrent = tier === currentTier;
          const isDone = reachedTiers.has(tier) && !isCurrent;
          return (
            <li
              key={tier}
              aria-current={isCurrent ? 'step' : undefined}
              className={`rounded-2xl border p-3 text-center ${
                isCurrent
                  ? 'border-brand-accent/40 bg-brand-accent/10'
                  : isDone
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : 'border-white/10 bg-white/5'
              }`}
            >
              <div className="flex items-center justify-center gap-1.5">
                {isDone ? (
                  <CheckCircle2 size={14} className="text-emerald-400" />
                ) : (
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                      isCurrent
                        ? 'bg-brand-accent text-slate-900'
                        : 'bg-white/10 text-neutral-200/60'
                    }`}
                  >
                    {index + 1}
                  </span>
                )}
                <span
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isCurrent
                      ? 'text-brand-accent'
                      : isDone
                        ? 'text-emerald-400'
                        : 'text-neutral-200/40'
                  }`}
                >
                  {TIER_LABELS[tier]}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-neutral-200/40">
                {isCurrent ? 'Current' : isDone ? 'Completed' : 'Not reached'}
              </p>
            </li>
          );
        })}
      </ol>

      {/* Progress bar for the current tier */}
      {remaining && currentTier && (
        <div>
          <div className="flex justify-between text-xs text-neutral-200/50 mb-1.5">
            <span>{TIER_LABELS[currentTier]} progress</span>
            <span>{Math.round(remaining.percentElapsed)}% of time used</span>
          </div>
          <div
            role="progressbar"
            aria-label={`${TIER_LABELS[currentTier]} time used`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(remaining.percentElapsed)}
            className="h-2.5 w-full overflow-hidden rounded-full bg-white/10"
          >
            <div
              className={`h-full rounded-full transition-all ${
                remaining.overdue
                  ? 'bg-red-500'
                  : remaining.percentElapsed >= 75
                    ? 'bg-amber-400'
                    : 'bg-brand-accent'
              }`}
              style={{ width: `${remaining.percentElapsed}%` }}
            />
          </div>
        </div>
      )}

      {/* Timeline of tier entries */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-widest text-neutral-200/50 mb-3">
          Escalation timeline
        </h3>
        <ol className="border-l border-white/20 ml-2 space-y-4">
          {history.map((entry) => (
            <li key={entry.tier} className="relative pl-5">
              <span
                className={`absolute top-1.5 -left-[5px] h-2.5 w-2.5 rounded-full ${
                  entry.tier === currentTier
                    ? 'bg-brand-accent'
                    : 'bg-emerald-500'
                }`}
              />
              <p className="text-sm font-semibold text-white">
                Entered {TIER_LABELS[entry.tier]}
              </p>
              <p className="text-xs text-neutral-200/50">
                {format(new Date(entry.enteredAt), 'MMM d, yyyy · h:mm a')}
                {entry.completedAt &&
                  ` — ended ${format(new Date(entry.completedAt), 'MMM d, yyyy')}`}
              </p>
            </li>
          ))}
        </ol>
      </div>

      {/* Next steps */}
      {nextSteps.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-amber-300 mb-2">
            {remaining?.overdue ? (
              <AlertTriangle size={16} />
            ) : (
              <Hourglass size={16} />
            )}
            Next steps &amp; required actions
          </h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-100/80">
            {nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
