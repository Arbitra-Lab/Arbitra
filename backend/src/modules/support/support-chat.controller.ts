import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SupportChatService } from './support-chat.service';
import {
  SupportChatMessageDto,
  SupportEscalationDto,
  SupportFeedbackDto,
} from './dto/support-chat.dto';

@ApiTags('Community & Support')
@Controller('support/chat')
export class SupportChatController {
  constructor(private readonly supportChatService: SupportChatService) {}

  @Post('messages')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Ask the support assistant',
    description:
      'Answers questions about escrow, disputes, payments and the platform. The conversation is logged for training; complex questions are flagged for escalation.',
  })
  @ApiResponse({ status: 200, description: 'Assistant reply' })
  async sendMessage(
    @Body() dto: SupportChatMessageDto,
    @Req() req: { user?: { id: string } },
  ) {
    return this.supportChatService.reply(dto, req.user?.id);
  }

  @Post('feedback')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Rate an assistant answer as helpful or not' })
  async rate(@Body() dto: SupportFeedbackDto) {
    return this.supportChatService.rate(dto);
  }

  @Post('escalate')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @ApiOperation({
    summary: 'Hand the conversation over to the support team',
  })
  @ApiResponse({ status: 201, description: 'Support ticket created' })
  async escalate(
    @Body() dto: SupportEscalationDto,
    @Req() req: { user?: { id: string } },
  ) {
    return this.supportChatService.escalate(dto, req.user?.id);
  }
}
