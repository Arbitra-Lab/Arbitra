import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { EmailService } from '../notifications/email.service';
import {
  AlertPayload,
  AlertSeverity,
  buildAlertFingerprint,
  EscalationTier,
  HealthDegradationPayload,
} from './alert.types';

@Injectable()
export class ErrorNotificationService {
  private readonly logger = new Logger(ErrorNotificationService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
    private readonly httpService: HttpService,
  ) {}

  isEnabled(): boolean {
    return (
      this.configService.get<string>('ERROR_NOTIFICATION_ENABLED') === 'true'
    );
  }

  getRecipientsForTier(tier: EscalationTier): string[] {
    const oncall = this.configService.get<string>('ALERT_ONCALL_EMAIL');
    const escalation = this.configService.get<string>('ALERT_ESCALATION_EMAIL');
    const management = this.configService.get<string>('ALERT_MANAGEMENT_EMAIL');

    switch (tier) {
      case EscalationTier.ONCALL:
        return this.parseEmails(oncall);
      case EscalationTier.TEAM:
        return this.parseEmails(escalation ?? oncall);
      case EscalationTier.MANAGEMENT:
        return this.parseEmails(management ?? escalation ?? oncall);
      default:
        return [];
    }
  }

  async notifyAlert(alert: AlertPayload, tier: EscalationTier): Promise<void> {
    if (!this.isEnabled()) {
      this.logger.debug('Error notifications disabled; alert logged only');
      return;
    }

    const severity = this.resolveSeverity(alert.labels.severity);
    const recipients = this.getRecipientsForTier(tier);
    const subject = this.buildSubject(alert, severity, tier);
    const message = this.buildMessage(alert, severity, tier);

    if (recipients.length > 0) {
      await Promise.all(
        recipients.map((email) =>
          this.emailService
            .sendAlertEmail(email, subject, {
              message,
              details: {
                alertname: alert.labels.alertname,
                severity,
                tier,
                summary: alert.annotations.summary,
                description: alert.annotations.description,
                labels: alert.labels,
                startsAt: alert.startsAt,
              },
            })
            .catch((error: unknown) => {
              this.logger.error(
                `Failed to send alert email to ${email}`,
                error instanceof Error ? error.stack : String(error),
              );
            }),
        ),
      );
    } else {
      this.logger.warn(
        `No recipients configured for escalation tier ${tier}; alert not emailed`,
      );
    }

    if (this.shouldNotifySlack(severity, tier)) {
      await this.sendSlackNotification(subject, message);
    }

    if (this.shouldNotifyPagerDuty(severity)) {
      await this.sendPagerDutyEvent('trigger', alert, severity);
    }
  }

  async notifyResolved(alert: AlertPayload): Promise<void> {
    if (!this.isEnabled()) {
      return;
    }

    const severity = this.resolveSeverity(alert.labels.severity);
    if (!this.isActionableSeverity(severity)) {
      return;
    }

    const subject = `[RESOLVED] ${alert.labels.alertname ?? 'Alert'}`;
    const message = `Alert resolved: ${alert.annotations.summary ?? alert.labels.alertname}`;

    const recipients = this.getRecipientsForTier(EscalationTier.ONCALL);
    if (recipients.length > 0) {
      await Promise.all(
        recipients.map((email) =>
          this.emailService
            .sendAlertEmail(email, subject, { message })
            .catch((error: unknown) => {
              this.logger.error(
                `Failed to send resolved alert email to ${email}`,
                error instanceof Error ? error.stack : String(error),
              );
            }),
        ),
      );
    }

    await this.sendSlackNotification(subject, message);

    if (this.isActionableSeverity(severity)) {
      await this.sendPagerDutyEvent('resolve', alert, severity);
    }
  }

  async notifyHealthDegradation(
    payload: HealthDegradationPayload,
  ): Promise<void> {
    if (!this.isEnabled()) {
      this.logger.warn(
        `Health degradation (${payload.status}): ${payload.summary}`,
      );
      return;
    }

    const tier =
      payload.status === 'error' ? EscalationTier.ONCALL : EscalationTier.TEAM;
    const subject = `[${payload.status.toUpperCase()}] Arbitra health check degraded`;
    const message = `${payload.summary}\n\nServices:\n${JSON.stringify(payload.services, null, 2)}`;

    const recipients = this.getRecipientsForTier(tier);
    if (recipients.length > 0) {
      await Promise.all(
        recipients.map((email) =>
          this.emailService
            .sendAlertEmail(email, subject, {
              message,
              details: payload.services,
            })
            .catch((error: unknown) => {
              this.logger.error(
                `Failed to send health degradation email to ${email}`,
                error instanceof Error ? error.stack : String(error),
              );
            }),
        ),
      );
    }

    await this.sendSlackNotification(subject, message);
  }

  private async sendSlackNotification(
    subject: string,
    message: string,
  ): Promise<void> {
    const webhookUrl = this.configService.get<string>(
      'SLACK_ALERT_WEBHOOK_URL',
    );
    if (!webhookUrl) {
      this.logger.debug(
        'SLACK_ALERT_WEBHOOK_URL not configured; skipping Slack',
      );
      return;
    }

    try {
      await firstValueFrom(
        this.httpService.post(webhookUrl, {
          text: `*${subject}*\n${message}`,
        }),
      );
      this.logger.log('Alert notification sent to Slack');
    } catch (error: unknown) {
      this.logger.error(
        'Failed to send Slack alert notification',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * PagerDuty Events API v2 (https://developer.pagerduty.com/docs/events-api-v2/trigger-events/).
   * Gated on PAGERDUTY_ROUTING_KEY being configured, same pattern as
   * sendSlackNotification — silently skipped (not an error) when unset, so
   * this is opt-in per deployment rather than a hard dependency.
   *
   * dedup_key uses the alert's fingerprint so a later "resolve" event
   * closes the same PagerDuty incident the "trigger" opened, instead of
   * PagerDuty treating every alert occurrence as a new incident.
   */
  private async sendPagerDutyEvent(
    action: 'trigger' | 'resolve',
    alert: AlertPayload,
    severity: AlertSeverity,
  ): Promise<void> {
    const routingKey = this.configService.get<string>('PAGERDUTY_ROUTING_KEY');
    if (!routingKey) {
      this.logger.debug(
        'PAGERDUTY_ROUTING_KEY not configured; skipping PagerDuty',
      );
      return;
    }

    const dedupKey = buildAlertFingerprint(alert);
    const body =
      action === 'trigger'
        ? {
            routing_key: routingKey,
            event_action: 'trigger',
            dedup_key: dedupKey,
            payload: {
              summary:
                alert.annotations.summary ??
                alert.labels.alertname ??
                'Arbitra alert',
              source: alert.labels.instance ?? 'arbitra-backend',
              severity: this.toPagerDutySeverity(severity),
              custom_details: {
                description: alert.annotations.description,
                labels: alert.labels,
                startsAt: alert.startsAt,
              },
            },
          }
        : {
            routing_key: routingKey,
            event_action: 'resolve',
            dedup_key: dedupKey,
          };

    try {
      await firstValueFrom(
        this.httpService.post('https://events.pagerduty.com/v2/enqueue', body),
      );
      this.logger.log(`PagerDuty ${action} event sent`);
    } catch (error: unknown) {
      this.logger.error(
        `Failed to send PagerDuty ${action} event`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private toPagerDutySeverity(
    severity: AlertSeverity,
  ): 'critical' | 'error' | 'warning' | 'info' {
    switch (severity) {
      case AlertSeverity.CRITICAL:
        return 'critical';
      case AlertSeverity.HIGH:
        return 'error';
      case AlertSeverity.WARNING:
      case AlertSeverity.MEDIUM:
        return 'warning';
      default:
        return 'info';
    }
  }

  shouldNotifyPagerDuty(severity: AlertSeverity): boolean {
    return [AlertSeverity.CRITICAL, AlertSeverity.HIGH].includes(severity);
  }

  private buildSubject(
    alert: AlertPayload,
    severity: AlertSeverity,
    tier: EscalationTier,
  ): string {
    const alertName = alert.labels.alertname ?? 'UnknownAlert';
    const tierLabel =
      tier === EscalationTier.ONCALL
        ? 'On-Call'
        : tier === EscalationTier.TEAM
          ? 'Escalated'
          : 'Management';
    return `[${severity.toUpperCase()}][${tierLabel}] ${alertName}`;
  }

  private buildMessage(
    alert: AlertPayload,
    severity: AlertSeverity,
    tier: EscalationTier,
  ): string {
    const summary = alert.annotations.summary ?? alert.labels.alertname;
    const description =
      alert.annotations.description ?? 'No additional description provided.';
    return [
      `Severity: ${severity}`,
      `Escalation tier: ${tier}`,
      `Summary: ${summary}`,
      `Description: ${description}`,
      `Started at: ${alert.startsAt}`,
    ].join('\n');
  }

  private resolveSeverity(raw?: string): AlertSeverity {
    const normalized = (raw ?? AlertSeverity.INFO).toLowerCase();
    if (Object.values(AlertSeverity).includes(normalized as AlertSeverity)) {
      return normalized as AlertSeverity;
    }
    return AlertSeverity.INFO;
  }

  isActionableSeverity(severity: AlertSeverity): boolean {
    return [
      AlertSeverity.CRITICAL,
      AlertSeverity.HIGH,
      AlertSeverity.WARNING,
    ].includes(severity);
  }

  shouldNotifySlack(severity: AlertSeverity, tier: EscalationTier): boolean {
    if (tier >= EscalationTier.TEAM) {
      return true;
    }
    return [AlertSeverity.CRITICAL, AlertSeverity.HIGH].includes(severity);
  }

  private parseEmails(value?: string | null): string[] {
    if (!value) {
      return [];
    }
    return value
      .split(',')
      .map((email) => email.trim())
      .filter(Boolean);
  }
}
