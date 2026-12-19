export type CaptchaProvider = 'recaptcha' | 'hcaptcha' | 'turnstile';

export interface CaptchaVerificationResult {
  success: boolean;
  provider: CaptchaProvider | 'disabled';
  // Only reCAPTCHA v3 returns a score (0-1, higher = more human); v2 and
  // the other providers only ever return pass/fail.
  score?: number;
  errorCodes?: string[];
}
