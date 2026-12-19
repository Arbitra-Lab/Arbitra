import { Request, Response, NextFunction } from 'express';
import { ApiVersionMiddleware } from './api-version.middleware';
import { MetricsService } from '../../modules/monitoring/metrics.service';
import {
  API_VERSION_HEADER,
  API_DEPRECATED_HEADER,
} from './api-version.constants';

describe('ApiVersionMiddleware', () => {
  let middleware: ApiVersionMiddleware;
  let mockMetricsService: Partial<MetricsService>;
  let next: NextFunction;

  const buildRequest = (path: string, method = 'GET'): Request =>
    ({ path, method }) as Request;

  const buildResponse = (): Response => {
    const headers: Record<string, string> = {};
    return {
      setHeader: jest.fn((name: string, value: string) => {
        headers[name] = value;
      }),
      getHeader: (name: string) => headers[name],
    } as unknown as Response;
  };

  beforeEach(() => {
    mockMetricsService = {
      recordDeprecatedApiUsage: jest.fn(),
    };
    middleware = new ApiVersionMiddleware(
      mockMetricsService as MetricsService,
    );
    next = jest.fn();
  });

  it('passes through requests that are not under /api/v<n>/', () => {
    const req = buildRequest('/health');
    const res = buildResponse();

    middleware.use(req, res, next);

    expect(res.setHeader).not.toHaveBeenCalled();
    expect(mockMetricsService.recordDeprecatedApiUsage).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });

  it('sets the version header for a known, active version without recording deprecation metrics', () => {
    const req = buildRequest('/api/v1/users');
    const res = buildResponse();

    middleware.use(req, res, next);

    expect(res.setHeader).toHaveBeenCalledWith(API_VERSION_HEADER, 'v1');
    expect(res.setHeader).not.toHaveBeenCalledWith(
      API_DEPRECATED_HEADER,
      expect.anything(),
    );
    expect(mockMetricsService.recordDeprecatedApiUsage).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });

  it('calls next for an unknown API version without touching metrics', () => {
    const req = buildRequest('/api/v9/users');
    const res = buildResponse();

    middleware.use(req, res, next);

    expect(res.setHeader).not.toHaveBeenCalled();
    expect(mockMetricsService.recordDeprecatedApiUsage).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });

  it('records a deprecated-usage metric when a deprecated version is called', () => {
    // Seed a deprecated v2 config directly: the module-level
    // API_VERSION_CONFIGS only ships an active v1 today.
    (middleware as unknown as {
      versionConfigs: Map<string, unknown>;
    }).versionConfigs.set('2', {
      version: '2',
      status: 'deprecated',
      migrationHint: 'Use /api/v3/users instead',
    });
    const req = buildRequest('/api/v2/users', 'POST');
    const res = buildResponse();

    middleware.use(req, res, next);

    expect(res.setHeader).toHaveBeenCalledWith(API_DEPRECATED_HEADER, 'true');
    expect(mockMetricsService.recordDeprecatedApiUsage).toHaveBeenCalledWith(
      'v2',
      '/api/v2/users',
      'POST',
    );
    expect(next).toHaveBeenCalled();
  });
});
