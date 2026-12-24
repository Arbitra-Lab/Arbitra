import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ServiceAuthGuard } from './service-auth.guard';

describe('ServiceAuthGuard', () => {
  let guard: ServiceAuthGuard;
  let jwtService: JwtService;
  let configService: ConfigService;

  beforeEach(() => {
    jwtService = new JwtService({});
    configService = {
      get: jest.fn().mockReturnValue('test-service-secret'),
    } as unknown as ConfigService;
    guard = new ServiceAuthGuard(jwtService, configService);
  });

  function contextWith(headerValue: string | undefined) {
    const request: any = {
      header: jest.fn().mockReturnValue(headerValue),
    };
    return {
      context: {
        switchToHttp: () => ({ getRequest: () => request }),
      } as any,
      request,
    };
  }

  it('rejects a request with no Authorization header', () => {
    const { context } = contextWith(undefined);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects a non-Bearer Authorization header', () => {
    const { context } = contextWith('Basic abc123');
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects an invalid/garbage token', () => {
    const { context } = contextWith('Bearer not-a-real-jwt');
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects a token signed with the wrong secret', () => {
    const token = jwtService.sign(
      { service: 'prometheus-scraper', scopes: ['monitoring:metrics'] },
      { secret: 'a-different-secret' },
    );
    const { context } = contextWith(`Bearer ${token}`);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects a validly signed token missing required claims', () => {
    const token = jwtService.sign(
      { foo: 'bar' },
      { secret: 'test-service-secret' },
    );
    const { context } = contextWith(`Bearer ${token}`);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('throws when SERVICE_JWT_SECRET is not configured', () => {
    (configService.get as jest.Mock).mockReturnValue(undefined);
    const token = jwtService.sign(
      { service: 'x', scopes: [] },
      { secret: 'anything' },
    );
    const { context } = contextWith(`Bearer ${token}`);
    expect(() => guard.canActivate(context)).toThrow(
      'SERVICE_JWT_SECRET is required to verify service calls',
    );
  });

  it('accepts a valid service token and attaches it to the request', () => {
    const token = jwtService.sign(
      { service: 'prometheus-scraper', scopes: ['monitoring:metrics'] },
      { secret: 'test-service-secret' },
    );
    const { context, request } = contextWith(`Bearer ${token}`);
    expect(guard.canActivate(context)).toBe(true);
    expect(request.service).toMatchObject({
      service: 'prometheus-scraper',
      scopes: ['monitoring:metrics'],
    });
  });
});
