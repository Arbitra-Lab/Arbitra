import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';
import { AuditService } from './audit.service';
import {
  AuditAction,
  AuditLevel,
  AuditStatus,
} from './entities/audit-log.entity';
import { AUDIT_LOG_KEY } from './decorators/audit-log.decorator';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    private readonly auditService: AuditService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    // Skip if AuditLog decorator is present to avoid double logging
    const hasAuditLogDecorator = this.reflector.get(
      AUDIT_LOG_KEY,
      context.getHandler(),
    );
    if (hasAuditLogDecorator) {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    const method = request.method;
    const url = request.url;
    // Assuming authentication middleware sets this; a service-authenticated
    // call (ServiceAuthGuard) has no end-user session, so fall back to its
    // service identity so inter-service calls are still attributed.
    const user = request.user ?? this.serviceAsAuditActor(request.service);
    const ipAddress = this.getClientIp(request);
    const userAgent = request.get('User-Agent');

    const startTime = Date.now();

    return next.handle().pipe(
      tap((data) => {
        const duration = Date.now() - startTime;

        // Log successful operations
        if (this.shouldLogRequest(method, url)) {
          this.logRequest(
            method,
            url,
            user,
            ipAddress,
            userAgent,
            AuditStatus.SUCCESS,
            response.statusCode,
            duration,
            data,
          ).catch((error) => {
            this.logger.error('Failed to log successful request', error);
          });
        }
      }),
      catchError((error) => {
        const duration = Date.now() - startTime;

        // Log failed operations
        this.logRequest(
          method,
          url,
          user,
          ipAddress,
          userAgent,
          AuditStatus.FAILURE,
          error.status || 500,
          duration,
          null,
          error.message,
        ).catch((logError) => {
          this.logger.error('Failed to log failed request', logError);
        });

        throw error;
      }),
    );
  }

  // Paths whose data is sensitive (PII, payments, KYC) and must always be audited,
  // even on GET reads, per the mandatory data-access audit trail requirement.
  private static readonly SENSITIVE_PATHS = [
    '/users',
    '/admin',
    '/audit',
    '/kyc',
    '/payments',
    '/metrics',
    '/cache/stats',
    '/api/database',
  ];

  private shouldLogRequest(method: string, url: string): boolean {
    // Log all non-GET requests and sensitive GET requests
    if (method !== 'GET') return true;

    return this.isSensitivePath(url);
  }

  private isSensitivePath(url: string): boolean {
    return AuditInterceptor.SENSITIVE_PATHS.some((path) => url.includes(path));
  }

  private async logRequest(
    method: string,
    url: string,
    user: any,
    ipAddress: string,
    userAgent: string,
    status: AuditStatus,
    responseStatus: number,
    duration: number,
    responseData?: any,
    errorMessage?: string,
  ): Promise<void> {
    const auditData = {
      action: this.mapMethodToAction(method),
      entityType: 'API',
      entityId: url,
      performedBy: user?.id,
      ipAddress,
      userAgent,
      status,
      errorMessage,
      ...(this.isSensitivePath(url) ? { level: AuditLevel.SECURITY } : {}),
      metadata: {
        method,
        url,
        responseStatus,
        duration,
        userEmail: user?.email,
        responseSize: responseData ? JSON.stringify(responseData).length : 0,
      },
    };

    await this.auditService.log(auditData);
  }

  private mapMethodToAction(method: string): AuditAction {
    switch (method) {
      case 'POST':
        return AuditAction.CREATE;
      case 'PUT':
      case 'PATCH':
        return AuditAction.UPDATE;
      case 'DELETE':
        return AuditAction.DELETE;
      default:
        return AuditAction.DATA_ACCESS;
    }
  }

  private serviceAsAuditActor(
    service: { service: string; scopes: string[] } | undefined,
  ): { id: string; email: string } | undefined {
    if (!service) return undefined;
    return { id: `service:${service.service}`, email: service.service };
  }

  private getClientIp(request: any): string {
    const xForwardedFor = request.headers['x-forwarded-for'];
    if (xForwardedFor) {
      return xForwardedFor.split(',')[0].trim();
    }
    return request.ip || request.connection.remoteAddress || 'unknown';
  }
}
