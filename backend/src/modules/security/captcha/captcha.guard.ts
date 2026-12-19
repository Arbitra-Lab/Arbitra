import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CaptchaService } from './captcha.service';
import { UsersService } from '../../users/users.service';
import {
  REQUIRE_CAPTCHA_KEY,
  RequireCaptchaOptions,
} from './require-captcha.decorator';

interface CaptchaRequest {
  body?: { captchaToken?: string; email?: string };
  ip?: string;
}

/**
 * Enforces CAPTCHA verification per #642's acceptance criteria. A missing
 * or failed CAPTCHA returns 400 (the client can show a fresh CAPTCHA and
 * retry) rather than an account-level block — the "soft limit" the issue
 * asks for: a legitimate user who fumbles the CAPTCHA just retries, they
 * are never locked out by this guard on their own account.
 *
 * `afterFailures` (set via @RequireCaptcha on the login route) makes the
 * requirement conditional on the target account's recorded failed-login
 * count, so a first login attempt never needs a CAPTCHA at all — only a
 * person (or bot) already failing repeatedly does.
 */
@Injectable()
export class CaptchaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly captchaService: CaptchaService,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.get<RequireCaptchaOptions | undefined>(
      REQUIRE_CAPTCHA_KEY,
      context.getHandler(),
    );
    if (!options) {
      return true;
    }

    const request = context.switchToHttp().getRequest<CaptchaRequest>();

    if (options.afterFailures !== undefined) {
      const required = await this.isRequiredAfterFailures(
        request.body?.email,
        options.afterFailures,
      );
      if (!required) {
        return true;
      }
    }

    const result = await this.captchaService.verify(
      request.body?.captchaToken,
      {
        action: context.getHandler().name,
        remoteIp: request.ip,
      },
    );

    if (!result.success) {
      throw new BadRequestException(
        'CAPTCHA verification failed. Please try again.',
      );
    }

    return true;
  }

  private async isRequiredAfterFailures(
    email: string | undefined,
    threshold: number,
  ): Promise<boolean> {
    if (!email) {
      // No identifiable account yet (e.g. a typo'd email on login) — fail
      // open on the gate itself rather than guessing; the login attempt
      // will fail for its own reasons regardless.
      return false;
    }
    const user = await this.usersService.findByEmail(email);
    return (user?.failedLoginAttempts ?? 0) >= threshold;
  }
}
