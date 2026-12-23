import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/;

export class SupportChatHistoryItemDto {
  @ApiProperty({ enum: ['user', 'assistant'] })
  @IsIn(['user', 'assistant'])
  role: 'user' | 'assistant';

  @ApiProperty()
  @IsString()
  @MaxLength(2000)
  content: string;
}

export class SupportChatMessageDto {
  @ApiProperty({
    description: 'Client-generated chat session id',
    example: 'c7a1f0d2-3b6e-4f1a-9d2b-8f1e2a3b4c5d',
  })
  @Matches(SESSION_ID)
  sessionId: string;

  @ApiProperty({ example: 'How does escrow work?' })
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  message: string;

  @ApiPropertyOptional({
    description: 'Recent turns of the conversation, oldest first',
    type: [SupportChatHistoryItemDto],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SupportChatHistoryItemDto)
  history?: SupportChatHistoryItemDto[];
}

export class SupportFeedbackDto {
  @ApiProperty()
  @Matches(SESSION_ID)
  sessionId: string;

  @ApiProperty({ description: 'Id of the assistant message being rated' })
  @IsUUID()
  messageId: string;

  @ApiProperty()
  @IsBoolean()
  helpful: boolean;
}

export class SupportEscalationDto {
  @ApiProperty()
  @Matches(SESSION_ID)
  sessionId: string;

  @ApiProperty({ example: 'My deposit was not released after move-out.' })
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  question: string;

  @ApiPropertyOptional({ example: 'tenant@example.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '/user/escrow' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  pageUrl?: string;
}
