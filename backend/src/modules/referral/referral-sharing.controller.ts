import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ReferralSharingService } from './referral-sharing.service';
import {
  LeaderboardQueryDto,
  RecordReferralClickDto,
  RecordReferralShareDto,
  UpdateLeaderboardOptInDto,
} from './dto/referral-sharing.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { User } from '../users/entities/user.entity';

@ApiTags('Referrals')
@Controller('referrals')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
export class ReferralSharingController {
  constructor(private readonly sharingService: ReferralSharingService) {}

  @Post('share')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Record that the user shared their referral link' })
  @ApiResponse({ status: 204, description: 'Share recorded' })
  async recordShare(
    @CurrentUser() user: User,
    @Body() dto: RecordReferralShareDto,
  ): Promise<void> {
    await this.sharingService.recordShare(user.id, dto.channel);
  }

  @Public()
  @Post('click')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ strict: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Record a click on a shared referral link' })
  @ApiResponse({ status: 204, description: 'Click recorded' })
  async recordClick(@Body() dto: RecordReferralClickDto): Promise<void> {
    await this.sharingService.recordClick(dto.code, dto.channel);
  }

  @Get('analytics')
  @ApiOperation({
    summary: 'Shares, clicks and click-through rate of the user referral link',
  })
  @ApiResponse({ status: 200, description: 'Return share analytics' })
  async getAnalytics(@CurrentUser() user: User) {
    return this.sharingService.getAnalytics(user.id);
  }

  @Get('leaderboard')
  @ApiOperation({ summary: 'Top referrers who opted in to the leaderboard' })
  @ApiResponse({ status: 200, description: 'Return the leaderboard' })
  async getLeaderboard(
    @CurrentUser() user: User,
    @Query() query: LeaderboardQueryDto,
  ) {
    return this.sharingService.getLeaderboard(user.id, query.limit ?? 10);
  }

  @Put('leaderboard/opt-in')
  @ApiOperation({ summary: 'Join or leave the referral leaderboard' })
  @ApiResponse({ status: 200, description: 'Return the saved preference' })
  async setLeaderboardOptIn(
    @CurrentUser() user: User,
    @Body() dto: UpdateLeaderboardOptInDto,
  ) {
    return this.sharingService.setLeaderboardOptIn(
      user.id,
      dto.optedIn,
      dto.displayName,
    );
  }
}
