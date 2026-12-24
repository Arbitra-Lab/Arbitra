import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ServiceScopeGuard } from './service-scope.guard';

describe('ServiceScopeGuard', () => {
  let reflector: Reflector;
  let guard: ServiceScopeGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new ServiceScopeGuard(reflector);
  });

  function contextWith(
    requiredScope: string | undefined,
    service: { service: string; scopes: string[] } | undefined,
  ) {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(requiredScope);
    return {
      switchToHttp: () => ({ getRequest: () => ({ service }) }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as any;
  }

  it('allows access when the route requires no scope', () => {
    const context = contextWith(undefined, undefined);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects when a scope is required but no service identity is present', () => {
    const context = contextWith('monitoring:metrics', undefined);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('rejects a service whose scopes do not include the required one', () => {
    const context = contextWith('monitoring:database', {
      service: 'ops-dashboard',
      scopes: ['monitoring:metrics'],
    });
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('allows a service whose scopes include the required one', () => {
    const context = contextWith('monitoring:metrics', {
      service: 'prometheus-scraper',
      scopes: ['monitoring:metrics', 'monitoring:cache'],
    });
    expect(guard.canActivate(context)).toBe(true);
  });
});
