import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SupportChatMessage } from './entities/support-chat-message.entity';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportChatController } from './support-chat.controller';
import { SupportChatService } from './support-chat.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([SupportChatMessage, SupportTicket]),
    NotificationsModule,
  ],
  controllers: [SupportChatController],
  providers: [SupportChatService],
})
export class SupportModule {}
