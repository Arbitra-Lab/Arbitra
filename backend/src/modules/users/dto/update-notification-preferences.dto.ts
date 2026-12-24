import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { GranularNotificationPreferences } from '../../notifications/notification-preferences.util';

class EmailNotificationPreferencesDto {
  @ApiProperty()
  @IsBoolean()
  newPropertyMatches: boolean;

  @ApiProperty()
  @IsBoolean()
  paymentReminders: boolean;

  @ApiProperty()
  @IsBoolean()
  maintenanceUpdates: boolean;
}

class PushNotificationPreferencesDto {
  @ApiProperty()
  @IsBoolean()
  newMessages: boolean;

  @ApiProperty()
  @IsBoolean()
  criticalAlerts: boolean;
}

class NotificationPreferencesDto {
  @ApiProperty({ type: EmailNotificationPreferencesDto })
  @IsObject()
  @ValidateNested()
  @Type(() => EmailNotificationPreferencesDto)
  email: EmailNotificationPreferencesDto;

  @ApiProperty({ type: PushNotificationPreferencesDto })
  @IsObject()
  @ValidateNested()
  @Type(() => PushNotificationPreferencesDto)
  push: PushNotificationPreferencesDto;

  @ApiProperty()
  @IsBoolean()
  inAppSummary: boolean;

  @ApiPropertyOptional({
    description:
      'Granular settings: matrix[eventType][channel][urgency] booleans, ' +
      'quietHours { enabled, start, end, timezone } and digest { frequency }. ' +
      'Unknown keys and malformed values are dropped and fall back to defaults.',
    example: {
      matrix: {
        payment: {
          email: { critical: true, high: true, medium: true, low: false },
          sms: { critical: true, high: false, medium: false, low: false },
          push: { critical: true, high: true, medium: true, low: true },
        },
      },
      quietHours: {
        enabled: true,
        start: '22:00',
        end: '07:00',
        timezone: 'Africa/Lagos',
      },
      digest: { frequency: 'daily' },
    },
  })
  @IsOptional()
  @IsObject()
  granular?: GranularNotificationPreferences;
}

export class UpdateNotificationPreferencesDto {
  @ApiProperty({ type: NotificationPreferencesDto })
  @IsObject()
  @ValidateNested()
  @Type(() => NotificationPreferencesDto)
  notifications: NotificationPreferencesDto;

  @ApiProperty({ enum: ['light', 'dark', 'system'] })
  @IsIn(['light', 'dark', 'system'])
  appearanceTheme: 'light' | 'dark' | 'system';

  @ApiProperty()
  @IsString()
  language: string;

  @ApiProperty()
  @IsString()
  currency: string;
}
