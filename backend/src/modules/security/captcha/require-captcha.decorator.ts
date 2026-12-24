import { SetMetadata } from '@nestjs/common';

export const REQUIRE_CAPTCHA_KEY = 'requireCaptcha';

export interface RequireCaptchaOptions {
  /**
   * Only enforce CAPTCHA once the account identified by the request body's
   * `email` has at least this many recorded failed login attempts (#642:
   * "login (after 3 failures)"). Omit to always require it (signup,
   * payment).
   */
  afterFailures?: number;
}

export const RequireCaptcha = (options: RequireCaptchaOptions = {}) =>
  SetMetadata(REQUIRE_CAPTCHA_KEY, options);
