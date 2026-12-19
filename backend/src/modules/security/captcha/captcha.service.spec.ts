import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import { CaptchaService } from './captcha.service';

describe('CaptchaService', () => {
  let service: CaptchaService;
  let httpService: { post: jest.Mock };
  const config: Record<string, string> = {
    CAPTCHA_PROVIDER: 'recaptcha',
    CAPTCHA_SECRET_KEY: 'test-secret',
  };

  beforeEach(async () => {
    httpService = { post: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CaptchaService,
        {
          provide: ConfigService,
          useValue: { get: (key: string) => config[key] ?? null },
        },
        { provide: HttpService, useValue: httpService },
      ],
    }).compile();

    service = module.get(CaptchaService);
  });

  it('reports configured when provider and secret are both set', () => {
    expect(service.isConfigured()).toBe(true);
  });

  it('reports not configured when the secret is missing', () => {
    config.CAPTCHA_SECRET_KEY = undefined as unknown as string;
    expect(service.isConfigured()).toBe(false);
    config.CAPTCHA_SECRET_KEY = 'test-secret';
  });

  it('passes verification with a disabled result when not configured', async () => {
    config.CAPTCHA_PROVIDER = undefined as unknown as string;

    const result = await service.verify('any-token', { action: 'login' });

    expect(result).toEqual({ success: true, provider: 'disabled' });
    expect(httpService.post).not.toHaveBeenCalled();
    config.CAPTCHA_PROVIDER = 'recaptcha';
  });

  it('fails verification when the token is missing but a provider is configured', async () => {
    const result = await service.verify(undefined, { action: 'login' });

    expect(result.success).toBe(false);
    expect(result.errorCodes).toContain('missing-input-response');
    expect(httpService.post).not.toHaveBeenCalled();
  });

  it('calls the reCAPTCHA verify endpoint and reports success', async () => {
    httpService.post.mockReturnValue(
      of({ data: { success: true, score: 0.9 } }),
    );

    const result = await service.verify('good-token', {
      action: 'register',
      remoteIp: '1.2.3.4',
    });

    expect(httpService.post).toHaveBeenCalledWith(
      'https://www.google.com/recaptcha/api/siteverify',
      expect.stringContaining('secret=test-secret'),
      expect.any(Object),
    );
    expect(result).toEqual({
      success: true,
      provider: 'recaptcha',
      score: 0.9,
      errorCodes: undefined,
    });
  });

  it('calls the hCaptcha verify endpoint when that provider is configured', async () => {
    config.CAPTCHA_PROVIDER = 'hcaptcha';
    httpService.post.mockReturnValue(of({ data: { success: true } }));

    await service.verify('good-token', { action: 'login' });

    expect(httpService.post).toHaveBeenCalledWith(
      'https://hcaptcha.com/siteverify',
      expect.any(String),
      expect.any(Object),
    );
    config.CAPTCHA_PROVIDER = 'recaptcha';
  });

  it('reports failure with the provider error codes when verification is rejected', async () => {
    httpService.post.mockReturnValue(
      of({
        data: { success: false, 'error-codes': ['invalid-input-response'] },
      }),
    );

    const result = await service.verify('bad-token', { action: 'login' });

    expect(result.success).toBe(false);
    expect(result.errorCodes).toEqual(['invalid-input-response']);
  });

  it('fails closed (not throws) when the provider request itself errors', async () => {
    httpService.post.mockReturnValue(
      throwError(() => new Error('network down')),
    );

    const result = await service.verify('any-token', { action: 'login' });

    expect(result.success).toBe(false);
    expect(result.errorCodes).toContain('verification-request-failed');
  });
});
