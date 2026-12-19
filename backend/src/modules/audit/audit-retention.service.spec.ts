import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditRetentionService } from './audit-retention.service';
import { AuditLog, AuditLevel } from './entities/audit-log.entity';

describe('AuditRetentionService', () => {
  let service: AuditRetentionService;
  const mockAuditLogRepository = {
    delete: jest.fn().mockResolvedValue({ affected: 0 }),
  };
  const mockConfigService = {
    get: jest.fn().mockReturnValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockAuditLogRepository.delete.mockResolvedValue({ affected: 0 });
    mockConfigService.get.mockReturnValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditRetentionService,
        {
          provide: getRepositoryToken(AuditLog),
          useValue: mockAuditLogRepository,
        },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<AuditRetentionService>(AuditRetentionService);
  });

  it('defaults SECURITY-level retention to 730 days (2 years) when unconfigured', async () => {
    await service.performLogRetention();

    const securityDeleteCall = mockAuditLogRepository.delete.mock.calls.find(
      ([criteria]) => criteria.level === AuditLevel.SECURITY,
    );
    expect(securityDeleteCall).toBeDefined();

    const cutoff: Date = securityDeleteCall[0].performed_at.value;
    const expectedCutoff = Date.now() - 730 * 24 * 60 * 60 * 1000;
    expect(Math.abs(cutoff.getTime() - expectedCutoff)).toBeLessThan(5000);
  });

  it('honors AUDIT_RETENTION_SECURITY_DAYS when configured', async () => {
    mockConfigService.get.mockImplementation((key: string) =>
      key === 'AUDIT_RETENTION_SECURITY_DAYS' ? '100' : undefined,
    );

    await service.performLogRetention();

    const securityDeleteCall = mockAuditLogRepository.delete.mock.calls.find(
      ([criteria]) => criteria.level === AuditLevel.SECURITY,
    );
    const cutoff: Date = securityDeleteCall[0].performed_at.value;
    const expectedCutoff = Date.now() - 100 * 24 * 60 * 60 * 1000;
    expect(Math.abs(cutoff.getTime() - expectedCutoff)).toBeLessThan(5000);
  });

  it('falls back to the 730-day default on a non-numeric override', async () => {
    mockConfigService.get.mockImplementation((key: string) =>
      key === 'AUDIT_RETENTION_SECURITY_DAYS' ? 'not-a-number' : undefined,
    );

    await service.performLogRetention();

    const securityDeleteCall = mockAuditLogRepository.delete.mock.calls.find(
      ([criteria]) => criteria.level === AuditLevel.SECURITY,
    );
    const cutoff: Date = securityDeleteCall[0].performed_at.value;
    const expectedCutoff = Date.now() - 730 * 24 * 60 * 60 * 1000;
    expect(Math.abs(cutoff.getTime() - expectedCutoff)).toBeLessThan(5000);
  });
});
