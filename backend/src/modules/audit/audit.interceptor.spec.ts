import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of, throwError } from 'rxjs';
import { CallHandler, ExecutionContext } from '@nestjs/common';
import { AuditInterceptor } from './audit.interceptor';
import { AuditService } from './audit.service';
import { AuditLevel, AuditStatus } from './entities/audit-log.entity';

describe('AuditInterceptor', () => {
  let interceptor: AuditInterceptor;
  let reflector: Reflector;
  const mockAuditService = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditInterceptor,
        { provide: AuditService, useValue: mockAuditService },
        Reflector,
      ],
    }).compile();

    interceptor = module.get<AuditInterceptor>(AuditInterceptor);
    reflector = module.get<Reflector>(Reflector);
    jest.clearAllMocks();
  });

  function buildContext(method: string, url: string): ExecutionContext {
    const request = {
      method,
      url,
      user: { id: 'user-1', email: 'user@example.com' },
      headers: {},
      ip: '127.0.0.1',
      connection: {},
      get: () => 'test-agent',
    };
    const response = { statusCode: 200 };
    return {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
      getHandler: () => jest.fn(),
    } as unknown as ExecutionContext;
  }

  function buildHandler(
    result: any = { ok: true },
    error?: Error,
  ): CallHandler {
    return {
      handle: () => (error ? throwError(() => error) : of(result)),
    };
  }

  it('skips logging entirely when @AuditLog decorator is present', (done) => {
    jest.spyOn(reflector, 'get').mockReturnValue({ action: 'x' });
    const context = buildContext('GET', '/kyc/status');

    interceptor.intercept(context, buildHandler()).subscribe(() => {
      expect(mockAuditService.log).not.toHaveBeenCalled();
      done();
    });
  });

  it.each([
    '/kyc/status',
    '/kyc/expiry-info',
    '/payments/123',
    '/payments/analytics/summary',
  ])('logs sensitive GET reads at SECURITY level: %s', async (url) => {
    jest.spyOn(reflector, 'get').mockReturnValue(undefined);
    const context = buildContext('GET', url);

    await firstValueFrom(interceptor.intercept(context, buildHandler()));

    expect(mockAuditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        status: AuditStatus.SUCCESS,
        level: AuditLevel.SECURITY,
      }),
    );
  });

  it('does not log a non-sensitive GET read', (done) => {
    jest.spyOn(reflector, 'get').mockReturnValue(undefined);
    const context = buildContext('GET', '/health');

    interceptor.intercept(context, buildHandler()).subscribe(() => {
      expect(mockAuditService.log).not.toHaveBeenCalled();
      done();
    });
  });

  it('always logs non-GET requests, without forcing SECURITY level', (done) => {
    jest.spyOn(reflector, 'get').mockReturnValue(undefined);
    const context = buildContext('POST', '/health/ping');

    interceptor.intercept(context, buildHandler()).subscribe(() => {
      expect(mockAuditService.log).toHaveBeenCalledTimes(1);
      const auditData = mockAuditService.log.mock.calls[0][0];
      expect(auditData.level).toBeUndefined();
      done();
    });
  });

  it('logs failed sensitive GET reads at SECURITY level with FAILURE status', (done) => {
    jest.spyOn(reflector, 'get').mockReturnValue(undefined);
    const context = buildContext('GET', '/payments/123');
    const error: any = new Error('boom');
    error.status = 500;

    interceptor.intercept(context, buildHandler(undefined, error)).subscribe({
      error: () => {
        expect(mockAuditService.log).toHaveBeenCalledWith(
          expect.objectContaining({
            status: AuditStatus.FAILURE,
            level: AuditLevel.SECURITY,
            errorMessage: 'boom',
          }),
        );
        done();
      },
    });
  });
});
