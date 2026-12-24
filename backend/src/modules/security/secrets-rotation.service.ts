import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  SecretsManagerClient,
  DescribeSecretCommand,
  RotateSecretCommand,
} from '@aws-sdk/client-secrets-manager';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { EmailService } from '../notifications/email.service';

export interface SecretRotationOutcome {
  secretId: string;
  rotated: boolean;
  reason: string;
}

/**
 * Automates periodic rotation of secrets stored in AWS Secrets Manager
 * (database passwords, API keys, JWT secrets, etc.).
 *
 * This only *requests* rotation from AWS — the actual new-value generation
 * and update happens in the AWS-managed rotation Lambda attached to each
 * secret (configured outside this codebase, per secret, in the AWS
 * console/CLI/Terraform). That split is intentional: AWS Secrets Manager's
 * rotation model always requires a per-secret rotation Lambda to know how
 * to produce and apply a new value for that specific credential type, and
 * nothing in an application repo can substitute for that infra-side setup.
 *
 * Consumers (e.g. DatabaseEncryptionKeyService.getActiveKey()) already read
 * the secret's current value on every call rather than caching it, so a
 * completed rotation takes effect for them without an application restart.
 */
@Injectable()
export class SecretsRotationService {
  private readonly logger = new Logger(SecretsRotationService.name);
  private readonly client: SecretsManagerClient | null;

  constructor(
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
  ) {
    const region = this.configService.get<string>('AWS_REGION');
    this.client = region ? new SecretsManagerClient({ region }) : null;
  }

  /** Secret ARNs/names this service manages, from a comma-separated env var. */
  private getManagedSecretIds(): string[] {
    const raw = this.configService.get<string>('SECRETS_ROTATION_SECRET_IDS', '');
    return raw
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  }

  private getRotationIntervalDays(): number {
    return Number(
      this.configService.get<string>('SECRETS_ROTATION_INTERVAL_DAYS', '90'),
    );
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async runScheduledRotation(): Promise<void> {
    if (!this.client) {
      this.logger.debug(
        'Secrets rotation skipped: AWS_REGION not configured, no Secrets Manager client',
      );
      return;
    }

    const secretIds = this.getManagedSecretIds();
    if (secretIds.length === 0) {
      this.logger.debug(
        'Secrets rotation skipped: SECRETS_ROTATION_SECRET_IDS not configured',
      );
      return;
    }

    for (const secretId of secretIds) {
      await this.rotateIfDue(secretId);
    }
  }

  /** Checks one secret's last-rotated date and rotates it if the interval has elapsed. */
  async rotateIfDue(secretId: string): Promise<SecretRotationOutcome> {
    let due: boolean;
    try {
      due = await this.isDueForRotation(secretId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.recordFailure(secretId, message);
      return { secretId, rotated: false, reason: message };
    }

    if (!due) {
      return { secretId, rotated: false, reason: 'not yet due' };
    }

    // rotateNow() reports its own failures (audit log + alert) and never
    // rethrows, so there is no double-reporting here.
    return this.rotateNow(secretId);
  }

  private async isDueForRotation(secretId: string): Promise<boolean> {
    const client = this.requireClient();
    const description = await client.send(
      new DescribeSecretCommand({ SecretId: secretId }),
    );

    const intervalMs = this.getRotationIntervalDays() * 24 * 60 * 60 * 1000;
    const lastRotated = description.LastRotatedDate
      ? new Date(description.LastRotatedDate).getTime()
      : description.CreatedDate
        ? new Date(description.CreatedDate).getTime()
        : 0;

    return Date.now() - lastRotated >= intervalMs;
  }

  /** Requests AWS Secrets Manager to run the secret's configured rotation Lambda now. */
  async rotateNow(secretId: string): Promise<SecretRotationOutcome> {
    const client = this.requireClient();

    try {
      await client.send(new RotateSecretCommand({ SecretId: secretId }));

      await this.auditService.logSuccess(
        AuditAction.SECRET_ROTATED,
        'Secret',
        secretId,
        undefined,
        undefined,
        undefined,
        { intervalDays: this.getRotationIntervalDays() },
      );
      this.logger.log(`Rotation requested for secret ${secretId}`);

      return { secretId, rotated: true, reason: 'rotation requested' };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.recordFailure(secretId, message);
      return { secretId, rotated: false, reason: message };
    }
  }

  private async recordFailure(secretId: string, message: string): Promise<void> {
    await this.auditService.logFailure(
      AuditAction.SECRET_ROTATION_FAILED,
      'Secret',
      secretId,
      message,
    );
    this.logger.error(`Secret rotation failed for ${secretId}: ${message}`);

    const alertEmail = this.configService.get<string>('SECURITY_ALERT_EMAIL');
    if (alertEmail) {
      try {
        await this.emailService.sendAlertEmail(
          alertEmail,
          `Secret rotation failed: ${secretId}`,
          { message: `Automatic rotation failed for secret ${secretId}`, details: { error: message } },
        );
      } catch (alertError) {
        this.logger.error(
          `Failed to send secret-rotation-failure alert for ${secretId}`,
          alertError instanceof Error ? alertError.stack : String(alertError),
        );
      }
    }
  }

  private requireClient(): SecretsManagerClient {
    if (!this.client) {
      throw new Error('AWS_REGION must be configured for secrets rotation');
    }
    return this.client;
  }
}
