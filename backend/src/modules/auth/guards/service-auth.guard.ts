import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';

export interface ServiceJwtPayload {
  /** Identifies the calling service, e.g. "prometheus-scraper", "ops-dashboard". */
  service: string;
  /** Scopes this service identity is allowed to use (checked by ServiceScopeGuard). */
  scopes: string[];
}

export type RequestWithService = Request & {
  service?: ServiceJwtPayload;
};

/**
 * Zero-trust guard for internal/infra endpoints (monitoring, database
 * introspection, etc.) that are not meant for end users and have no
 * user session to authenticate. Every request must carry its own signed
 * service identity in `Authorization: Bearer <serviceJwt>`, verified
 * against a secret separate from the end-user JWT_SECRET so a leaked user
 * token can never be replayed here and vice versa.
 */
@Injectable()
export class ServiceAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithService>();
    const authHeader = request.header('authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing service bearer token');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const secret = this.configService.get<string>('SERVICE_JWT_SECRET');
    if (!secret) {
      throw new Error('SERVICE_JWT_SECRET is required to verify service calls');
    }

    let payload: ServiceJwtPayload;
    try {
      payload = this.jwtService.verify<ServiceJwtPayload>(token, { secret });
    } catch {
      throw new UnauthorizedException('Invalid or expired service token');
    }

    if (!payload.service || !Array.isArray(payload.scopes)) {
      throw new UnauthorizedException('Malformed service token');
    }

    request.service = payload;
    return true;
  }
}
