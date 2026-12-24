import { ExecutionContext, BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { CaptchaGuard } from './captcha.guard';
import { CaptchaService } from './captcha.service';
import { UsersService } from '../../users/users.service';

function makeContext(body: Record<string, unknown>, ip = '1.2.3.4') {
  return {
    switchToHttp: () => ({ getRequest: () => ({ body, ip }) }),
    getHandler: () => function login() {},
  } as unknown as ExecutionContext;
}

describe('CaptchaGuard', () => {
  let guard: CaptchaGuard;
  let reflector: { get: jest.Mock };
  let captchaService: jest.Mocked<Pick<CaptchaService, 'verify'>>;
  let usersService: jest.Mocked<Pick<UsersService, 'findByEmail'>>;

  beforeEach(async () => {
    reflector = { get: jest.fn() };
    captchaService = { verify: jest.fn() };
    usersService = { findByEmail: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CaptchaGuard,
        { provide: Reflector, useValue: reflector },
        { provide: CaptchaService, useValue: captchaService },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();

    guard = module.get(CaptchaGuard);
  });

  it('allows the request through when the route has no @RequireCaptcha metadata', async () => {
    reflector.get.mockReturnValue(undefined);

    await expect(guard.canActivate(makeContext({}))).resolves.toBe(true);
    expect(captchaService.verify).not.toHaveBeenCalled();
  });

  it('verifies the token when CAPTCHA is unconditionally required (signup/payment)', async () => {
    reflector.get.mockReturnValue({});
    captchaService.verify.mockResolvedValue({
      success: true,
      provider: 'recaptcha',
    });

    const allowed = await guard.canActivate(
      makeContext({ captchaToken: 'tok' }),
    );

    expect(allowed).toBe(true);
    expect(captchaService.verify).toHaveBeenCalledWith('tok', {
      action: 'login',
      remoteIp: '1.2.3.4',
    });
  });

  it('throws 400 (not a hard block) when verification fails', async () => {
    reflector.get.mockReturnValue({});
    captchaService.verify.mockResolvedValue({
      success: false,
      provider: 'recaptcha',
      errorCodes: ['invalid-input-response'],
    });

    await expect(
      guard.canActivate(makeContext({ captchaToken: 'bad' })),
    ).rejects.toThrow(BadRequestException);
  });

  describe('afterFailures (login)', () => {
    it('skips verification entirely when the account is under the failure threshold', async () => {
      reflector.get.mockReturnValue({ afterFailures: 3 });
      usersService.findByEmail.mockResolvedValue({
        failedLoginAttempts: 1,
      } as any);

      const allowed = await guard.canActivate(
        makeContext({ email: 'a@b.com' }),
      );

      expect(allowed).toBe(true);
      expect(captchaService.verify).not.toHaveBeenCalled();
    });

    it('requires verification once the account is at or over the failure threshold', async () => {
      reflector.get.mockReturnValue({ afterFailures: 3 });
      usersService.findByEmail.mockResolvedValue({
        failedLoginAttempts: 3,
      } as any);
      captchaService.verify.mockResolvedValue({
        success: true,
        provider: 'recaptcha',
      });

      const allowed = await guard.canActivate(
        makeContext({ email: 'a@b.com', captchaToken: 'tok' }),
      );

      expect(allowed).toBe(true);
      expect(captchaService.verify).toHaveBeenCalled();
    });

    it('fails open on the gate (no verification call) when no email is present yet', async () => {
      reflector.get.mockReturnValue({ afterFailures: 3 });

      const allowed = await guard.canActivate(makeContext({}));

      expect(allowed).toBe(true);
      expect(usersService.findByEmail).not.toHaveBeenCalled();
      expect(captchaService.verify).not.toHaveBeenCalled();
    });

    it('treats an unknown account as zero failures (never requires captcha)', async () => {
      reflector.get.mockReturnValue({ afterFailures: 3 });
      usersService.findByEmail.mockResolvedValue(null);

      const allowed = await guard.canActivate(
        makeContext({ email: 'nobody@example.com' }),
      );

      expect(allowed).toBe(true);
      expect(captchaService.verify).not.toHaveBeenCalled();
    });
  });
});
