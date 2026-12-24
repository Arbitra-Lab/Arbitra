export enum AlertSeverity {
  CRITICAL = 'critical',
  HIGH = 'high',
  WARNING = 'warning',
  MEDIUM = 'medium',
  INFO = 'info',
}

export enum EscalationTier {
  ONCALL = 1,
  TEAM = 2,
  MANAGEMENT = 3,
}

export interface AlertPayload {
  status: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  endsAt?: string;
  generatorURL: string;
}

export interface TrackedAlert {
  fingerprint: string;
  alert: AlertPayload;
  severity: AlertSeverity;
  firstFiredAt: Date;
  lastEscalationTier: EscalationTier;
  // Set by POST /api/alerts/:fingerprint/acknowledge (#653). An
  // acknowledgment defers the next (TEAM) escalation tier — someone is
  // already on it — but does not block the final (MANAGEMENT) "force
  // escalation" tier, which fires regardless so a stale ack can't suppress
  // visibility into a long-running incident forever.
  acknowledgedAt?: Date;
  acknowledgedBy?: string;
}

/**
 * Stable identity for an alert across firing/resolved pairs, independent of
 * label insertion order. Shared by ErrorEscalationService (tracking) and
 * ErrorNotificationService (PagerDuty's dedup_key) so a "resolve" event
 * always maps back to the same tracked/opened alert as its "trigger".
 */
export function buildAlertFingerprint(alert: AlertPayload): string {
  const labels = Object.keys(alert.labels)
    .sort()
    .map((key) => `${key}=${alert.labels[key]}`)
    .join('|');
  return `${alert.labels.alertname ?? 'unknown'}::${labels}`;
}

export interface HealthDegradationPayload {
  status: 'warning' | 'error';
  summary: string;
  services: Record<string, unknown>;
}
