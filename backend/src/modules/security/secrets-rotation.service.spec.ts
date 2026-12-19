import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { SecretsRotationService } from './secrets-rotation.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { EmailService } from '../notifications/email.service';

const mockSend = jest.fn();

jest.mock('@aws-sdk/client-secrets-manager', () => {
  const actual = jest.requireActual('@aws-sdk/client-secrets-manager');
  return {
    ...actual,
    SecretsManagerClient: jest.fn().mockImplementation(() => ({
      send: mockSend,
    })),
  };
});

describe('SecretsRotationService', () => {
  let service: SecretsRotationService;
  let auditService: jest.Mocked<AuditService>;
  let emailService: jest.Mocked<EmailService>;
  let config: Record<string, string>;

  beforeEach(async () => {
    jest.clearAllMocks();
    config = {
      AWS_REGION: 'us-east-1',
      SECRETS_ROTATION_SECRET_IDS: 'db-password,jwt-secret',
      SECRETS_ROTATION_INTERVAL_DAYS: '90',
      SECURITY_ALERT_EMAIL: 'ops@example.com',
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SecretsRotationService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: string) =>
              key in config ? config[key] : defaultValue,
            ),
          },
        },
        {
          provide: AuditService,
          useValue: {
            logSuccess: jest.fn(),
            logFailure: jest.fn(),
          },
        },
        {
          provide: EmailService,
          useValue: {
            sendAlertEmail: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get(SecretsRotationService);
    auditService = module.get(AuditService);
    emailService = module.get(EmailService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('rotateIfDue', () => {
    it('rotates a secret whose rotation interval has elapsed', async () => {
      mockSend.mockResolvedValueOnce({
        LastRotatedDate: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
      }); // DescribeSecretCommand
      mockSend.mockResolvedValueOnce({}); // RotateSecretCommand

      const result = await service.rotateIfDue('db-password');

      expect(result.rotated).toBe(true);
      expect(mockSend).toHaveBeenCalledTimes(2);
      expect(auditService.logSuccess).toHaveBeenCalledWith(
        AuditAction.SECRET_ROTATED,
        'Secret',
        'db-password',
        undefined,
        undefined,
        undefined,
        { intervalDays: 90 },
      );
    });

    it('does not rotate a secret that was rotated recently', async () => {
      mockSend.mockResolvedValueOnce({
        LastRotatedDate: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
      });

      const result = await service.rotateIfDue('db-password');

      expect(result.rotated).toBe(false);
      expect(result.reason).toBe('not yet due');
      expect(mockSend).toHaveBeenCalledTimes(1);
      expect(auditService.logSuccess).not.toHaveBeenCalled();
    });

    it('falls back to CreatedDate when the secret has never been rotated', async () => {
      mockSend.mockResolvedValueOnce({
        CreatedDate: new Date(Date.now() - 200 * 24 * 60 * 60 * 1000),
      });
      mockSend.mockResolvedValueOnce({});

      const result = await service.rotateIfDue('jwt-secret');

      expect(result.rotated).toBe(true);
    });

    it('records a failure and alerts ops when the describe call throws', async () => {
      mockSend.mockRejectedValueOnce(new Error('AWS throttled'));

      const result = await service.rotateIfDue('db-password');

      expect(result.rotated).toBe(false);
      expect(result.reason).toBe('AWS throttled');
      expect(auditService.logFailure).toHaveBeenCalledWith(
        AuditAction.SECRET_ROTATION_FAILED,
        'Secret',
        'db-password',
        'AWS throttled',
      );
      expect(emailService.sendAlertEmail).toHaveBeenCalledWith(
        'ops@example.com',
        expect.stringContaining('db-password'),
        expect.objectContaining({ details: { error: 'AWS throttled' } }),
      );
    });

    it('records a failure when the rotate call itself throws', async () => {
      mockSend.mockResolvedValueOnce({
        LastRotatedDate: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
      });
      mockSend.mockRejectedValueOnce(new Error('rotation lambda missing'));

      const result = await service.rotateIfDue('db-password');

      expect(result.rotated).toBe(false);
      expect(auditService.logFailure).toHaveBeenCalledWith(
        AuditAction.SECRET_ROTATION_FAILED,
        'Secret',
        'db-password',
        'rotation lambda missing',
      );
      // The failure must be recorded exactly once: rotateNow() reports its own
      // failure and rotateIfDue() must not report the same failure again.
      expect(auditService.logFailure).toHaveBeenCalledTimes(1);
    });

    it('does not alert ops when no alert email is configured', async () => {
      delete config.SECURITY_ALERT_EMAIL;
      mockSend.mockRejectedValueOnce(new Error('boom'));

      await service.rotateIfDue('db-password');

      expect(emailService.sendAlertEmail).not.toHaveBeenCalled();
    });
  });

  describe('runScheduledRotation', () => {
    it('does nothing when no secret ids are configured', async () => {
      delete config.SECRETS_ROTATION_SECRET_IDS;

      await service.runScheduledRotation();

      expect(mockSend).not.toHaveBeenCalled();
    });

    it('checks every configured secret', async () => {
      mockSend.mockResolvedValue({
        LastRotatedDate: new Date(),
      });

      await service.runScheduledRotation();

      // One DescribeSecretCommand per configured secret (db-password, jwt-secret).
      expect(mockSend).toHaveBeenCalledTimes(2);
    });
  });

  describe('without AWS_REGION configured', () => {
    it('skips scheduled rotation entirely', async () => {
      delete config.AWS_REGION;
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          SecretsRotationService,
          {
            provide: ConfigService,
            useValue: {
              get: jest.fn((key: string, defaultValue?: string) =>
                key in config ? config[key] : defaultValue,
              ),
            },
          },
          { provide: AuditService, useValue: { logSuccess: jest.fn(), logFailure: jest.fn() } },
          { provide: EmailService, useValue: { sendAlertEmail: jest.fn() } },
        ],
      }).compile();
      const unconfiguredService = module.get(SecretsRotationService);

      await unconfiguredService.runScheduledRotation();

      expect(mockSend).not.toHaveBeenCalled();
    });
  });
});
