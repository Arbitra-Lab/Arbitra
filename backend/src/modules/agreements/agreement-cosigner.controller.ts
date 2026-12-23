import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { User } from '../users/entities/user.entity';
import { AgreementCosignerService } from './agreement-cosigner.service';
import { InviteCosignerDto, SignCosignerDto } from './dto/cosigner.dto';

/** Tenant-side management of co-signers on an agreement (#573). */
@ApiTags('Rent Agreements')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('agreements/:agreementId/cosigners')
export class AgreementCosignerController {
  constructor(private readonly cosignerService: AgreementCosignerService) {}

  @Get()
  @ApiOperation({ summary: 'List co-signers and their status' })
  list(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @CurrentUser() user: User,
  ) {
    return this.cosignerService.list(agreementId, user);
  }

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Invite a co-signer by email (tenant only)' })
  @ApiResponse({ status: 201, description: 'Invitation sent' })
  invite(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @CurrentUser() user: User,
    @Body() dto: InviteCosignerDto,
  ) {
    return this.cosignerService.invite(agreementId, user, dto);
  }

  @Post(':cosignerId/resend')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @ApiOperation({ summary: 'Re-send the invitation with a new link' })
  resend(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Param('cosignerId', ParseUUIDPipe) cosignerId: string,
    @CurrentUser() user: User,
  ) {
    return this.cosignerService.resend(agreementId, cosignerId, user);
  }

  @Delete(':cosignerId')
  @ApiOperation({ summary: 'Withdraw a co-signer invitation' })
  revoke(
    @Param('agreementId', ParseUUIDPipe) agreementId: string,
    @Param('cosignerId', ParseUUIDPipe) cosignerId: string,
    @CurrentUser() user: User,
  ) {
    return this.cosignerService.revoke(agreementId, cosignerId, user);
  }
}

/** Co-signer side: open the emailed link, review and sign (#573). */
@ApiTags('Rent Agreements')
@UseGuards(JwtAuthGuard)
@Controller('cosigner-invites')
export class CosignerInviteController {
  constructor(private readonly cosignerService: AgreementCosignerService) {}

  @Public()
  @Get(':token')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Agreement to review for a co-signer invitation' })
  getInvite(@Param('token') token: string) {
    return this.cosignerService.getInvite(token);
  }

  @Public()
  @Post(':token/sign')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Sign the agreement as co-signer' })
  sign(
    @Param('token') token: string,
    @Body() dto: SignCosignerDto,
    @Req() req: { ip?: string },
  ) {
    return this.cosignerService.sign(token, dto, req.ip);
  }

  @Public()
  @Post(':token/decline')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Decline the co-signer invitation' })
  decline(@Param('token') token: string) {
    return this.cosignerService.decline(token);
  }
}
