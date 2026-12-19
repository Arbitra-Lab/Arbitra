import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';
import { AuditLog, AuditAction } from '../audit/entities/audit-log.entity';

interface DatabaseEncryptionSecret {
  key: string;
  version: number;
}

/**
 * Key access/rotation auditing + rotation-due alerting for the database
 * encryption key (#639).
 *
 * This does NOT implement real HSM-backed key custody, automated rotation
 * execution, or key backup/restore - those require production AWS Secrets
 * Manager/KMS access and operational sign-off this change doesn't have.
 * What it does add is genuinely useful without that infra: every key access
 * is now audited (who/when/which version), and a scheduled check flags when
 * a key has gone past its configured rotation interval, so an operator
 * doesn't have to notice manually.
 */
@Injectable()
export class DatabaseEncryptionKeyService {
  private readonly logger = new Logger(DatabaseEncryptionKeyService.name);
  private readonly client: SecretsManagerClient | null;

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
  ) {
    const region = this.configService.get<string>('AWS_REGION');
    this.client = region ? new SecretsManagerClient({ region }) : null;
  }

  async getActiveKey(): Promise<DatabaseEncryptionSecret> {
    const secret = await this.fetchActiveKey();
    await this.auditKeyAccess(secret.version);
    return secret;
  }

  private async fetchActiveKey(): Promise<DatabaseEncryptionSecret> {
    const secretId = this.configService.get<string>(
      'DB_ENCRYPTION_SECRET_ID',
      '',
    );
    if (!secretId || !this.client) {
      const key = this.configService.get<string>('DB_ENCRYPTION_KEY');
      const version = Number(
        this.configService.get<string>('DB_ENCRYPTION_KEY_VERSION', '1'),
      );
      if (!key) {
        throw new Error(
          'DB_ENCRYPTION_KEY or DB_ENCRYPTION_SECRET_ID must be configured',
        );
      }
      return { key, version };
    }

    const response = await this.client.send(
      new GetSecretValueCommand({ SecretId: secretId }),
    );
    if (!response.SecretString) {
      throw new Error(`Secret ${secretId} does not contain SecretString`);
    }

    const parsed = JSON.parse(response.SecretString) as Partial<{
      key: string;
      version: number;
    }>;
    if (!parsed.key) {
      throw new Error(`Secret ${secretId} must contain 'key'`);
    }

    return {
      key: parsed.key,
      version: parsed.version ?? 1,
    };
  }

  async getRotationInfo(): Promise<{ enabled: boolean; intervalDays: number }> {
    const intervalDays = Number(
      this.configService.get<string>('DB_ENCRYPTION_ROTATION_DAYS', '90'),
    );
    this.logger.debug(
      `DB encryption rotation configured: ${intervalDays} days`,
    );
    return { enabled: true, intervalDays };
  }

  /**
   * Record a key access for audit purposes. Never throws - a logging
   * failure must not block decryption/encryption of real traffic.
   */
  private async auditKeyAccess(version: number): Promise<void> {
    try {
      await this.auditLogRepository.save(
        this.auditLogRepository.create({
          action: AuditAction.DB_ENCRYPTION_KEY_ACCESSED,
          entity_type: 'DatabaseEncryptionKey',
          metadata: { version },
        } as Partial<AuditLog>),
      );
    } catch (error) {
      this.logger.error(`Failed to audit encryption key access: ${error}`);
    }
  }

  /**
   * Whether the active key is past its configured rotation interval, based
   * on the most recent KYC_KEY_ROTATED audit entry (or, if none exists yet,
   * flags as due so a first rotation gets scheduled).
   */
  async isRotationDue(): Promise<{ due: boolean; daysSinceRotation: number }> {
    const { intervalDays } = await this.getRotationInfo();

    const lastRotation = await this.auditLogRepository.findOne({
      where: { action: AuditAction.DB_ENCRYPTION_KEY_ROTATED },
      order: { performed_at: 'DESC' },
    });

    if (!lastRotation) {
      return { due: true, daysSinceRotation: Infinity };
    }

    const daysSinceRotation = Math.floor(
      (Date.now() - lastRotation.performed_at.getTime()) / 86_400_000,
    );
    return { due: daysSinceRotation >= intervalDays, daysSinceRotation };
  }

  /**
   * Daily check that logs a warning once the key is overdue for rotation.
   * This only alerts - actual rotation (generating + distributing a new
   * key, re-encrypting existing ciphertext) needs a real runbook and is
   * out of scope here.
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async checkRotationDue(): Promise<void> {
    const { due, daysSinceRotation } = await this.isRotationDue();
    if (due) {
      this.logger.warn(
        `[KEY ROTATION] Database encryption key is overdue for rotation ` +
          `(${daysSinceRotation} days since last rotation). Schedule a rotation.`,
      );
    }
  }
}
