import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DatabaseEncryptionKeyService } from './database-encryption-key.service';
import { AuditLog, AuditAction } from '../audit/entities/audit-log.entity';

function mockAuditRepo() {
  return {
    create: jest.fn((entity) => entity),
    save: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn().mockResolvedValue(null),
  };
}

describe('DatabaseEncryptionKeyService', () => {
  let service: DatabaseEncryptionKeyService;
  let auditRepo: ReturnType<typeof mockAuditRepo>;
  let config: Record<string, string>;

  beforeEach(async () => {
    auditRepo = mockAuditRepo();
    config = {
      DB_ENCRYPTION_KEY: 'a'.repeat(64),
      DB_ENCRYPTION_KEY_VERSION: '3',
      DB_ENCRYPTION_ROTATION_DAYS: '90',
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DatabaseEncryptionKeyService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn(
              (key: string, fallback?: string) => config[key] ?? fallback,
            ),
          },
        },
        { provide: getRepositoryToken(AuditLog), useValue: auditRepo },
      ],
    }).compile();

    service = module.get<DatabaseEncryptionKeyService>(
      DatabaseEncryptionKeyService,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('returns the configured key and audits the access', async () => {
    const secret = await service.getActiveKey();
    expect(secret.key).toBe(config.DB_ENCRYPTION_KEY);
    expect(secret.version).toBe(3);

    expect(auditRepo.save).toHaveBeenCalledTimes(1);
    const saved = auditRepo.create.mock.calls[0][0];
    expect(saved.action).toBe(AuditAction.DB_ENCRYPTION_KEY_ACCESSED);
    expect(saved.metadata.version).toBe(3);
  });

  it('does not throw when auditing the key access fails', async () => {
    auditRepo.save.mockRejectedValueOnce(new Error('db down'));
    await expect(service.getActiveKey()).resolves.toMatchObject({
      key: config.DB_ENCRYPTION_KEY,
    });
  });

  it('throws when no key is configured', async () => {
    delete config.DB_ENCRYPTION_KEY;
    await expect(service.getActiveKey()).rejects.toThrow(
      'DB_ENCRYPTION_KEY or DB_ENCRYPTION_SECRET_ID must be configured',
    );
  });

  describe('isRotationDue', () => {
    it('reports due when no rotation has ever been recorded', async () => {
      const result = await service.isRotationDue();
      expect(result.due).toBe(true);
      expect(result.daysSinceRotation).toBe(Infinity);
    });

    it('reports not due when rotated recently', async () => {
      auditRepo.findOne.mockResolvedValueOnce({
        performed_at: new Date(),
      });
      const result = await service.isRotationDue();
      expect(result.due).toBe(false);
    });

    it('reports due when past the configured rotation interval', async () => {
      auditRepo.findOne.mockResolvedValueOnce({
        performed_at: new Date(Date.now() - 100 * 86_400_000),
      });
      const result = await service.isRotationDue();
      expect(result.due).toBe(true);
      expect(result.daysSinceRotation).toBeGreaterThanOrEqual(100);
    });
  });

  describe('checkRotationDue', () => {
    it('logs a warning when rotation is due', async () => {
      const warnSpy = jest.spyOn((service as any).logger, 'warn');
      await service.checkRotationDue();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('overdue for rotation'),
      );
    });

    it('does not warn when rotation is not due', async () => {
      auditRepo.findOne.mockResolvedValueOnce({ performed_at: new Date() });
      const warnSpy = jest.spyOn((service as any).logger, 'warn');
      await service.checkRotationDue();
      expect(warnSpy).not.toHaveBeenCalled();
    });
  });
});
