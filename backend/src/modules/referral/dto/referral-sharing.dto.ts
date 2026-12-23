import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ReferralShareChannel } from '../entities/referral-share-event.entity';

export class RecordReferralShareDto {
  @ApiProperty({ enum: ReferralShareChannel, example: ReferralShareChannel.X })
  @IsEnum(ReferralShareChannel)
  channel: ReferralShareChannel;
}

export class RecordReferralClickDto {
  @ApiProperty({ example: 'AB12CD34' })
  @IsString()
  @Matches(/^[A-Za-z0-9]{4,32}$/)
  code: string;

  @ApiPropertyOptional({
    enum: ReferralShareChannel,
    default: ReferralShareChannel.LINK,
  })
  @IsOptional()
  @IsEnum(ReferralShareChannel)
  channel?: ReferralShareChannel;
}

export class UpdateLeaderboardOptInDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  optedIn: boolean;

  @ApiPropertyOptional({ example: 'Jane D.', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;
}

export class LeaderboardQueryDto {
  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
