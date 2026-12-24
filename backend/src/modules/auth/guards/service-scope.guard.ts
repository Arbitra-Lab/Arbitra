import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SERVICE_SCOPE_KEY } from '../decorators/require-service-scope.decorator';
import { RequestWithService } from './service-auth.guard';

/**
 * Authorization policy for service-to-service calls: given the scope
 * attached by @RequireServiceScope, checks the caller's own service
 * token actually grants it. Must run after ServiceAuthGuard, which
 * populates `request.service`.
 */
@Injectable()
export class ServiceScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredScope = this.reflector.getAllAndOverride<string>(
      SERVICE_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredScope) {
      return true;
    }

    const { service } = context.switchToHttp().getRequest<RequestWithService>();

    if (!service) {
      throw new ForbiddenException('Service not authenticated');
    }

    if (!service.scopes.includes(requiredScope)) {
      throw new ForbiddenException(
        `Service "${service.service}" lacks required scope "${requiredScope}"`,
      );
    }

    return true;
  }
}
