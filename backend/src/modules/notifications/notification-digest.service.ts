import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { User } from '../users/entities/user.entity';
import { UserNotificationPreference } from '../users/entities/user-notification-preference.entity';
import { EmailService } from './email.service';
import {
  decideDelivery,
  DigestFrequency,
  mergeGranularPreferences,
  NotificationEventType,
  resolveEventType,
  resolveUrgency,
} from './notification-preferences.util';

const BATCH_SIZE = 500;

const WINDOW_MS: Record<Exclude<DigestFrequency, 'off'>, number> = {
  hourly: 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
};

const EVENT_LABELS: Record<NotificationEventType, string> = {
  payment: 'Payments',
  dispute: 'Disputes',
  message: 'Messages',
  escrow: 'Escrow',
  property: 'Properties',
  system: 'Account & system',
};

/**
 * Groups non-critical notifications into an hourly or daily email for users
 * who chose a digest in their notification preferences (#569).
 */
@Injectable()
export class NotificationDigestService {
  private readonly logger = new Logger(NotificationDigestService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(UserNotificationPreference)
    private readonly preferencesRepository: Repository<UserNotificationPreference>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly emailService: EmailService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async sendHourlyDigests(): Promise<number> {
    return this.sendDigests('hourly');
  }

  @Cron(CronExpression.EVERY_DAY_AT_8AM)
  async sendDailyDigests(): Promise<number> {
    return this.sendDigests('daily');
  }

  /** Sends one digest per subscribed user; returns how many were sent. */
  async sendDigests(
    frequency: Exclude<DigestFrequency, 'off'>,
    now: Date = new Date(),
  ): Promise<number> {
    const since = new Date(now.getTime() - WINDOW_MS[frequency]);
    let sent = 0;

    for (let skip = 0; ; skip += BATCH_SIZE) {
      const records = await this.preferencesRepository.find({
        order: { createdAt: 'ASC' },
        skip,
        take: BATCH_SIZE,
      });
      if (records.length === 0) break;

      const subscribers = records.filter(
        (record) => this.granularOf(record).digest.frequency === frequency,
      );

      if (subscribers.length > 0) {
        const users = await this.userRepository.find({
          where: { id: In(subscribers.map((record) => record.userId)) },
        });
        const emails = new Map(users.map((user) => [user.id, user.email]));

        for (const record of subscribers) {
          const email = emails.get(record.userId);
          if (!email) continue;
          try {
            if (await this.sendDigestForUser(record, email, since, frequency)) {
              sent += 1;
            }
          } catch (error) {
            this.logger.error(
              `Failed to send ${frequency} digest to user ${record.userId}`,
              error instanceof Error ? error.stack : String(error),
            );
          }
        }
      }

      if (records.length < BATCH_SIZE) break;
    }

    if (sent > 0) {
      this.logger.log(`Sent ${sent} ${frequency} notification digest(s)`);
    }
    return sent;
  }

  private granularOf(record: UserNotificationPreference) {
    return mergeGranularPreferences(
      record.preferences?.notifications?.granular,
    );
  }

  private async sendDigestForUser(
    record: UserNotificationPreference,
    email: string,
    since: Date,
    frequency: Exclude<DigestFrequency, 'off'>,
  ): Promise<boolean> {
    const preferences = this.granularOf(record);

    const notifications = await this.notificationRepository.find({
      where: {
        userId: record.userId,
        isRead: false,
        createdAt: MoreThanOrEqual(since),
      },
      order: { createdAt: 'DESC' },
    });

    // Only notifications that the matrix routes to the email digest.
    const included = notifications.filter(
      (notification) =>
        decideDelivery(
          preferences,
          resolveEventType(notification.type),
          'email',
          resolveUrgency(notification.type),
        ) === 'digest',
    );
    if (included.length === 0) return false;

    const groups = new Map<NotificationEventType, Notification[]>();
    for (const notification of included) {
      const event = resolveEventType(notification.type);
      groups.set(event, [...(groups.get(event) ?? []), notification]);
    }

    const items = [...groups.entries()].map(
      ([event, entries]) =>
        `${EVENT_LABELS[event]} (${entries.length}): ${entries
          .slice(0, 5)
          .map((entry) => entry.title)
          .join(', ')}${entries.length > 5 ? ', …' : ''}`,
    );

    await this.emailService.sendNotificationEmail(
      email,
      `Your ${frequency} Arbitra digest: ${included.length} update${included.length === 1 ? '' : 's'}`,
      'notification-digest',
      {
        title: `Your ${frequency} notification digest`,
        message: `You have ${included.length} unread notification${included.length === 1 ? '' : 's'} since ${since.toUTCString()}.`,
        items,
      },
    );
    return true;
  }
}
