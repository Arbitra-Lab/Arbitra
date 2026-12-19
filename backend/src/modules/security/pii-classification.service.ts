import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { AuditLog, AuditAction } from '../audit/entities/audit-log.entity';

export enum PiiCategory {
  DIRECT_IDENTIFIER = 'DIRECT_IDENTIFIER', // email, phone, SSN - directly identifies a person
  CONTACT_INFO = 'CONTACT_INFO', // address
  FINANCIAL_IDENTIFIER = 'FINANCIAL_IDENTIFIER', // wallet address, bank account
  SENSITIVE_DOCUMENT = 'SENSITIVE_DOCUMENT', // KYC documents
}

export interface PiiFieldDefinition {
  entity: string;
  field: string;
  category: PiiCategory;
  encryptedAtRest: boolean;
  retentionDays: number | null; // null = retained indefinitely (e.g. required for compliance records)
}

/**
 * Registry of PII fields across the schema, their classification, whether
 * they're already encrypted at rest, and their data-minimization retention
 * window (#649).
 *
 * Encryption-at-rest status here reflects what's actually implemented today
 * (UserEntity already stores `*_encrypted` + `*_hash` columns alongside the
 * plaintext columns via EncryptionService) - this registry does not itself
 * add encryption to fields that don't have it.
 */
export const PII_FIELD_REGISTRY: PiiFieldDefinition[] = [
  {
    entity: 'User',
    field: 'email',
    category: PiiCategory.DIRECT_IDENTIFIER,
    encryptedAtRest: true,
    retentionDays: null,
  },
  {
    entity: 'User',
    field: 'phoneNumber',
    category: PiiCategory.DIRECT_IDENTIFIER,
    encryptedAtRest: true,
    retentionDays: null,
  },
  {
    entity: 'User',
    field: 'walletAddress',
    category: PiiCategory.FINANCIAL_IDENTIFIER,
    encryptedAtRest: true,
    retentionDays: null,
  },
  {
    entity: 'KycRecord',
    field: 'documentNumber',
    category: PiiCategory.SENSITIVE_DOCUMENT,
    encryptedAtRest: true,
    retentionDays: 2555, // 7 years, typical KYC/AML regulatory retention
  },
  {
    entity: 'User',
    field: 'address',
    category: PiiCategory.CONTACT_INFO,
    encryptedAtRest: false,
    retentionDays: 1095, // 3 years after last account activity
  },
];

@Injectable()
export class PiiClassificationService {
  private readonly logger = new Logger(PiiClassificationService.name);

  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
  ) {}

  /**
   * Look up how a field is classified. Returns null for fields not yet
   * registered - callers should treat unregistered fields on known PII
   * entities as a gap to fill in, not as "safe to ignore".
   */
  classify(entity: string, field: string): PiiFieldDefinition | null {
    return (
      PII_FIELD_REGISTRY.find(
        (f) => f.entity === entity && f.field === field,
      ) ?? null
    );
  }

  /**
   * All PII fields registered for a given entity.
   */
  fieldsFor(entity: string): PiiFieldDefinition[] {
    return PII_FIELD_REGISTRY.filter((f) => f.entity === entity);
  }

  /**
   * Any field anywhere that isn't encrypted at rest - used to drive the
   * compliance dashboard's "reasonable security procedures" check.
   */
  unencryptedFields(): PiiFieldDefinition[] {
    return PII_FIELD_REGISTRY.filter((f) => !f.encryptedAtRest);
  }

  /**
   * Record an access to PII fields for audit purposes (GDPR Art.30 / CCPA
   * 1798.100 processing records). Never throws - a logging failure must not
   * block the underlying read.
   */
  async logPiiAccess(
    actorId: string | null,
    entity: string,
    fields: string[],
    context?: string,
  ): Promise<void> {
    const piiFields = fields.filter((f) => this.classify(entity, f));
    if (piiFields.length === 0) return;

    try {
      await this.auditLogRepository.save(
        this.auditLogRepository.create({
          action: AuditAction.DATA_ACCESS,
          performed_by: actorId ?? undefined,
          entity_type: entity,
          metadata: { piiFields, context },
        } as Partial<AuditLog>),
      );
    } catch (error) {
      this.logger.error(
        `Failed to record PII access audit log for ${entity}: ${error}`,
      );
    }
  }

  /**
   * Fields whose retention window has elapsed for a given "last relevant
   * activity" date - the minimization/purge check from #649. Returns the
   * subset of an entity's PII fields that should be purged or anonymized,
   * given how long ago the record went stale.
   */
  fieldsDueForPurge(
    entity: string,
    lastActivityAt: Date,
    now: Date = new Date(),
  ): PiiFieldDefinition[] {
    const ageDays = (now.getTime() - lastActivityAt.getTime()) / 86_400_000;
    return this.fieldsFor(entity).filter(
      (f) => f.retentionDays !== null && ageDays > f.retentionDays,
    );
  }

  /**
   * Count of audit log entries recording PII access in a window, used by
   * the compliance report to evidence that access logging is actually
   * happening (not just configured).
   */
  async countPiiAccessEvents(from: Date, to: Date): Promise<number> {
    return this.auditLogRepository.count({
      where: {
        action: AuditAction.DATA_ACCESS,
        performed_at: Between(from, to),
      },
    });
  }
}
