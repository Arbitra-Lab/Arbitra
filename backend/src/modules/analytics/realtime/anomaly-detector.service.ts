import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AlertService } from '../../monitoring/alert.service';
import { AlertPayload, AlertSeverity } from '../../monitoring/alert.types';
import { ANALYTICS_SNAPSHOT_CHANNEL } from './analytics-event.types';
import { RealtimeMetricsSnapshot } from './realtime-metrics.types';

function parseNumber(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseFloat(raw ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Below this success rate (with enough volume) a payment alert fires. */
const PAYMENT_SUCCESS_RATE_FLOOR = parseNumber(
  process.env.ANALYTICS_ALERT_PAYMENT_SUCCESS_FLOOR,
  85,
);

/** Hysteresis: must recover above floor + this margin before resolving. */
const PAYMENT_SUCCESS_RATE_MARGIN = parseNumber(
  process.env.ANALYTICS_ALERT_PAYMENT_SUCCESS_MARGIN,
  5,
);

/** Minimum settled payments in the window before the rate is trustworthy. */
const PAYMENT_MIN_SAMPLE = parseNumber(
  process.env.ANALYTICS_ALERT_PAYMENT_MIN_SAMPLE,
  10,
);

/** Disputes-per-minute above which a surge alert fires. */
const DISPUTE_SURGE_PER_MINUTE = parseNumber(
  process.env.ANALYTICS_ALERT_DISPUTE_SURGE_PER_MIN,
  5,
);

const GENERATOR_URL = '/analytics/realtime/metrics';

interface RuleState {
  firing: boolean;
  startsAt: string | null;
}

/**
 * Evaluates each streamed snapshot against anomaly rules and drives the shared
 * {@link AlertService}. Rules are edge-triggered with hysteresis so a flapping
 * metric produces one firing and one resolved alert rather than a storm.
 */
@Injectable()
export class AnomalyDetectorService {
  private readonly logger = new Logger(AnomalyDetectorService.name);

  private readonly state = new Map<string, RuleState>();

  constructor(private readonly alertService: AlertService) {}

  @OnEvent(ANALYTICS_SNAPSHOT_CHANNEL, { async: true })
  async evaluate(snapshot: RealtimeMetricsSnapshot): Promise<void> {
    await Promise.all([
      this.evaluatePaymentSuccessRate(snapshot),
      this.evaluateDisputeSurge(snapshot),
    ]);
  }

  private async evaluatePaymentSuccessRate(
    snapshot: RealtimeMetricsSnapshot,
  ): Promise<void> {
    const settled = snapshot.payments.completed + snapshot.payments.failed;

    // Not enough volume to judge — leave state untouched.
    if (settled < PAYMENT_MIN_SAMPLE) {
      return;
    }

    const rate = snapshot.payments.successRate;
    const breached = rate < PAYMENT_SUCCESS_RATE_FLOOR;
    const recovered = rate >= PAYMENT_SUCCESS_RATE_FLOOR +
      PAYMENT_SUCCESS_RATE_MARGIN;

    await this.transition('payment-success-rate-drop', {
      shouldFire: breached,
      shouldResolve: recovered,
      severity: AlertSeverity.HIGH,
      summary: `Payment success rate dropped to ${rate}%`,
      description:
        `Over the last ${snapshot.windowSeconds}s, ${snapshot.payments.completed} ` +
        `of ${settled} settled payments succeeded (${rate}%), below the ` +
        `${PAYMENT_SUCCESS_RATE_FLOOR}% floor.`,
      labels: {
        metric: 'payment_success_rate',
        value: String(rate),
        threshold: String(PAYMENT_SUCCESS_RATE_FLOOR),
      },
      generatedAt: snapshot.generatedAt,
    });
  }

  private async evaluateDisputeSurge(
    snapshot: RealtimeMetricsSnapshot,
  ): Promise<void> {
    const perMinute = snapshot.disputes.perMinute;
    const breached = perMinute > DISPUTE_SURGE_PER_MINUTE;
    const recovered = perMinute <= DISPUTE_SURGE_PER_MINUTE;

    await this.transition('dispute-surge', {
      shouldFire: breached,
      shouldResolve: recovered,
      severity: AlertSeverity.WARNING,
      summary: `Dispute rate surged to ${perMinute}/min`,
      description:
        `Disputes are being filed at ${perMinute}/min over the last ` +
        `${snapshot.windowSeconds}s, above the ${DISPUTE_SURGE_PER_MINUTE}/min ` +
        `threshold (${snapshot.disputes.opened} opened in window).`,
      labels: {
        metric: 'dispute_rate_per_minute',
        value: String(perMinute),
        threshold: String(DISPUTE_SURGE_PER_MINUTE),
      },
      generatedAt: snapshot.generatedAt,
    });
  }

  /**
   * Edge-triggered rule transition: fires once on first breach, resolves once
   * on recovery, and otherwise does nothing.
   */
  private async transition(
    alertname: string,
    input: {
      shouldFire: boolean;
      shouldResolve: boolean;
      severity: AlertSeverity;
      summary: string;
      description: string;
      labels: Record<string, string>;
      generatedAt: string;
    },
  ): Promise<void> {
    const state = this.state.get(alertname) ?? { firing: false, startsAt: null };

    if (input.shouldFire && !state.firing) {
      const startsAt = input.generatedAt;
      this.state.set(alertname, { firing: true, startsAt });
      this.logger.warn(`Anomaly detected: ${alertname} — ${input.summary}`);
      await this.dispatch('firing', alertname, startsAt, input);
      return;
    }

    if (input.shouldResolve && state.firing) {
      this.state.set(alertname, { firing: false, startsAt: null });
      this.logger.log(`Anomaly cleared: ${alertname}`);
      await this.dispatch('resolved', alertname, state.startsAt, {
        ...input,
        summary: `${input.summary} — recovered`,
      });
    }
  }

  private async dispatch(
    status: 'firing' | 'resolved',
    alertname: string,
    startsAt: string | null,
    input: {
      severity: AlertSeverity;
      summary: string;
      description: string;
      labels: Record<string, string>;
      generatedAt: string;
    },
  ): Promise<void> {
    const alert: AlertPayload = {
      status,
      labels: {
        alertname,
        severity: input.severity,
        source: 'realtime-analytics',
        ...input.labels,
      },
      annotations: {
        summary: input.summary,
        description: input.description,
      },
      startsAt: startsAt ?? input.generatedAt,
      ...(status === 'resolved' ? { endsAt: input.generatedAt } : {}),
      generatorURL: GENERATOR_URL,
    };

    try {
      await this.alertService.handleAlert({ alerts: [alert] });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to dispatch ${alertname} alert: ${message}`);
    }
  }
}
