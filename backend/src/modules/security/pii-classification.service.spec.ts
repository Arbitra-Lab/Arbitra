import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  PiiClassificationService,
  PiiCategory,
} from './pii-classification.service';
import { AuditLog, AuditAction } from '../audit/entities/audit-log.entity';

function mockAuditRepo() {
  return {
    create: jest.fn((entity) => entity),
    save: jest.fn().mockResolvedValue(undefined),
    count: jest.fn().mockResolvedValue(0),
  };
}

describe('PiiClassificationService', () => {
  let service: PiiClassificationService;
  let auditRepo: ReturnType<typeof mockAuditRepo>;

  beforeEach(async () => {
    auditRepo = mockAuditRepo();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PiiClassificationService,
        { provide: getRepositoryToken(AuditLog), useValue: auditRepo },
      ],
    }).compile();

    service = module.get<PiiClassificationService>(PiiClassificationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('classifies a registered field', () => {
    const definition = service.classify('User', 'email');
    expect(definition?.category).toBe(PiiCategory.DIRECT_IDENTIFIER);
    expect(definition?.encryptedAtRest).toBe(true);
  });

  it('returns null for an unregistered field', () => {
    expect(service.classify('User', 'favoriteColor')).toBeNull();
  });

  it('lists all PII fields for an entity', () => {
    const fields = service.fieldsFor('User');
    expect(fields.map((f) => f.field)).toEqual(
      expect.arrayContaining([
        'email',
        'phoneNumber',
        'walletAddress',
        'address',
      ]),
    );
  });

  it('reports fields not encrypted at rest', () => {
    const unencrypted = service.unencryptedFields();
    expect(
      unencrypted.some((f) => f.entity === 'User' && f.field === 'address'),
    ).toBe(true);
    expect(unencrypted.some((f) => f.field === 'email')).toBe(false);
  });

  describe('logPiiAccess', () => {
    it('writes an audit log entry when accessed fields include PII', async () => {
      await service.logPiiAccess(
        'user-1',
        'User',
        ['email', 'notPii'],
        'profile view',
      );

      expect(auditRepo.save).toHaveBeenCalledTimes(1);
      const saved = auditRepo.create.mock.calls[0][0];
      expect(saved.action).toBe(AuditAction.DATA_ACCESS);
      expect(saved.entity_type).toBe('User');
      expect(saved.metadata.piiFields).toEqual(['email']);
    });

    it('does not write an audit log entry when no accessed field is PII', async () => {
      await service.logPiiAccess('user-1', 'User', ['notPii']);
      expect(auditRepo.save).not.toHaveBeenCalled();
    });

    it('swallows audit log write failures rather than throwing', async () => {
      auditRepo.save.mockRejectedValueOnce(new Error('db down'));
      await expect(
        service.logPiiAccess('user-1', 'User', ['email']),
      ).resolves.toBeUndefined();
    });
  });

  describe('fieldsDueForPurge', () => {
    it('flags fields whose retention window has elapsed', () => {
      const lastActivity = new Date('2020-01-01T00:00:00Z');
      const now = new Date('2026-01-01T00:00:00Z');
      const due = service.fieldsDueForPurge('User', lastActivity, now);
      expect(due.some((f) => f.field === 'address')).toBe(true);
    });

    it('never flags fields with a null (indefinite) retention window', () => {
      const lastActivity = new Date('2000-01-01T00:00:00Z');
      const now = new Date('2026-01-01T00:00:00Z');
      const due = service.fieldsDueForPurge('User', lastActivity, now);
      expect(due.some((f) => f.field === 'email')).toBe(false);
    });

    it('does not flag fields within their retention window', () => {
      const lastActivity = new Date();
      const due = service.fieldsDueForPurge('User', lastActivity);
      expect(due.length).toBe(0);
    });
  });

  it('counts PII access events in a period', async () => {
    auditRepo.count.mockResolvedValueOnce(7);
    const count = await service.countPiiAccessEvents(
      new Date('2026-01-01'),
      new Date('2026-02-01'),
    );
    expect(count).toBe(7);
  });
});
