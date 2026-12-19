import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { CaptchaProvider, CaptchaVerificationResult } from './captcha.types';

/**
 * Provider-agnostic CAPTCHA verification (#642). Supports reCAPTCHA
 * (v2/v3), hCaptcha and Cloudflare Turnstile, since all three share the
 * same shape: POST { secret, response, remoteip? } to the provider's
 * verify endpoint, get back { success, score?, "error-codes"? }.
 *
 * Gated on CAPTCHA_PROVIDER + CAPTCHA_SECRET_KEY being configured. When
 * unset, verification is skipped (treated as a pass) rather than
 * hard-failing every request — the same "optional integration, logged and
 * skipped when not configured" pattern as Slack/PagerDuty in
 * error-notification.service.ts. This keeps every environment without
 * live CAPTCHA keys (local dev, CI, and this PR's own test run) working,
 * at the cost of needing CAPTCHA_PROVIDER/CAPTCHA_SECRET_KEY actually set
 * in any environment that wants real bot protection — see the CaptchaGuard
 * for the soft-limit behavior on an actual verification failure.
 */
@Injectable()
export class CaptchaService {
  private readonly logger = new Logger(CaptchaService.name);

  private static readonly VERIFY_URLS: Record<CaptchaProvider, string> = {
    recaptcha: 'https://www.google.com/recaptcha/api/siteverify',
    hcaptcha: 'https://hcaptcha.com/siteverify',
    turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  };

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.getProvider() && this.getSecretKey());
  }

  async verify(
    token: string | undefined,
    context: { action: string; remoteIp?: string },
  ): Promise<CaptchaVerificationResult> {
    const provider = this.getProvider();
    const secretKey = this.getSecretKey();

    if (!provider || !secretKey) {
      this.logger.debug(
        'CAPTCHA_PROVIDER/CAPTCHA_SECRET_KEY not configured; skipping verification',
      );
      const result: CaptchaVerificationResult = {
        success: true,
        provider: 'disabled',
      };
      this.logAttempt(context.action, result);
      return result;
    }

    if (!token) {
      const result: CaptchaVerificationResult = {
        success: false,
        provider,
        errorCodes: ['missing-input-response'],
      };
      this.logAttempt(context.action, result);
      return result;
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post<{
          success: boolean;
          score?: number;
          'error-codes'?: string[];
        }>(
          CaptchaService.VERIFY_URLS[provider],
          new URLSearchParams({
            secret: secretKey,
            response: token,
            ...(context.remoteIp ? { remoteip: context.remoteIp } : {}),
          }).toString(),
          { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
        ),
      );

      const result: CaptchaVerificationResult = {
        success: response.data.success === true,
        provider,
        score: response.data.score,
        errorCodes: response.data['error-codes'],
      };
      this.logAttempt(context.action, result);
      return result;
    } catch (error: unknown) {
      this.logger.error(
        `CAPTCHA verification request failed (${provider})`,
        error instanceof Error ? error.stack : String(error),
      );
      const result: CaptchaVerificationResult = {
        success: false,
        provider,
        errorCodes: ['verification-request-failed'],
      };
      this.logAttempt(context.action, result);
      return result;
    }
  }

  private getProvider(): CaptchaProvider | undefined {
    const raw = this.configService.get<string>('CAPTCHA_PROVIDER');
    if (raw === 'recaptcha' || raw === 'hcaptcha' || raw === 'turnstile') {
      return raw;
    }
    return undefined;
  }

  private getSecretKey(): string | undefined {
    return this.configService.get<string>('CAPTCHA_SECRET_KEY') ?? undefined;
  }

  /**
   * Structured log line for each verification attempt, for the "CAPTCHA
   * logs for analysis" acceptance criterion — shipped to the same
   * logs-to-Loki pipeline as every other backend log (see #652's
   * observability stack), so pass/fail trends by action are queryable
   * without a dedicated table.
   */
  private logAttempt(action: string, result: CaptchaVerificationResult): void {
    const level = result.success ? 'log' : 'warn';
    this.logger[level](
      `captcha_verification action=${action} provider=${result.provider} success=${result.success}` +
        (result.score !== undefined ? ` score=${result.score}` : '') +
        (result.errorCodes?.length
          ? ` errors=${result.errorCodes.join(',')}`
          : ''),
    );
  }
}
