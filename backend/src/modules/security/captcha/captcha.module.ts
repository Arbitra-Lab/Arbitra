import { Global, Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { UsersModule } from '../../users/users.module';
import { CaptchaService } from './captcha.service';
import { CaptchaGuard } from './captcha.guard';

@Global()
@Module({
  imports: [HttpModule, UsersModule],
  providers: [CaptchaService, CaptchaGuard],
  exports: [CaptchaService, CaptchaGuard],
})
export class CaptchaModule {}
