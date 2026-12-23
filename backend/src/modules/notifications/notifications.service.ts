import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { NotificationsRealtimeService } from './notifications-realtime.service';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  UserPreferences,
  UserNotificationPreference,
} from '../users/entities/user-notification-preference.entity';
import {
  decideDelivery,
  DeliveryDecision,
  mergeGranularPreferences,
  NotificationChannel,
  NotificationUrgency,
  resolveEventType,
  resolveUrgency,
} from './notification-preferences.util';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(UserNotificationPreference)
    private readonly preferencesRepository: Repository<UserNotificationPreference>,
    private readonly realtimeService: NotificationsRealtimeService,
  ) {}

  async notify(
    userId: string,
    title: string,
    message: string,
    type: string,
    options: { urgency?: NotificationUrgency } = {},
  ): Promise<Notification> {
    const notification = this.notificationRepository.create({
      userId,
      title,
      message,
      type,
    });

    const saved = await this.notificationRepository.save(notification);

    const preferences = await this.getUserPreferences(userId);
    if (this.shouldDeliverRealtime(preferences, type, options.urgency)) {
      this.realtimeService.emitToUser(userId, saved);
    }

    this.logger.log(`Notification sent to user ${userId}: ${title}`);
    return saved;
  }

  async getUserNotifications(
    userId: string,
    filters?: { isRead?: boolean; type?: string },
  ): Promise<Notification[]> {
    const query = this.notificationRepository
      .createQueryBuilder('notification')
      .where('notification.userId = :userId', { userId })
      .orderBy('notification.createdAt', 'DESC');

    if (filters?.isRead !== undefined) {
      query.andWhere('notification.isRead = :isRead', {
        isRead: filters.isRead,
      });
    }

    if (filters?.type) {
      query.andWhere('notification.type = :type', { type: filters.type });
    }

    return query.getMany();
  }

  /**
   * How a notification of `type` should be handled on `channel` for this user:
   * sent now, held for the email digest, or suppressed. Senders of email/SMS
   * call this before dispatching so every channel honours the same matrix.
   */
  async getDeliveryDecision(
    userId: string,
    type: string,
    channel: NotificationChannel,
    urgency?: NotificationUrgency,
  ): Promise<DeliveryDecision> {
    const preferences = await this.getUserPreferences(userId);
    return decideDelivery(
      mergeGranularPreferences(preferences.notifications.granular),
      resolveEventType(type),
      channel,
      urgency ?? resolveUrgency(type),
    );
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.notificationRepository.count({
      where: {
        userId,
        isRead: false,
      },
    });
  }

  async markAsRead(
    notificationId: string,
    userId: string,
  ): Promise<Notification> {
    const notification = await this.notificationRepository.findOne({
      where: { id: notificationId, userId },
    });

    if (!notification) {
      throw new Error('Notification not found');
    }

    notification.isRead = true;
    return this.notificationRepository.save(notification);
  }

  async markAllAsRead(userId: string): Promise<void> {
    await this.notificationRepository.update(
      { userId, isRead: false },
      { isRead: true },
    );
  }

  async deleteNotification(
    notificationId: string,
    userId: string,
  ): Promise<void> {
    await this.notificationRepository.delete({
      id: notificationId,
      userId,
    });
  }

  async clearAll(userId: string): Promise<void> {
    await this.notificationRepository.delete({
      userId,
    });
  }

  private async getUserPreferences(userId: string): Promise<UserPreferences> {
    const record = await this.preferencesRepository.findOne({
      where: { userId },
    });

    if (!record) {
      return DEFAULT_NOTIFICATION_PREFERENCES;
    }

    const prefs = record.preferences;
    return {
      notifications: {
        email: {
          newPropertyMatches:
            prefs?.notifications?.email?.newPropertyMatches ??
            DEFAULT_NOTIFICATION_PREFERENCES.notifications.email
              .newPropertyMatches,
          paymentReminders:
            prefs?.notifications?.email?.paymentReminders ??
            DEFAULT_NOTIFICATION_PREFERENCES.notifications.email
              .paymentReminders,
          maintenanceUpdates:
            prefs?.notifications?.email?.maintenanceUpdates ??
            DEFAULT_NOTIFICATION_PREFERENCES.notifications.email
              .maintenanceUpdates,
        },
        push: {
          newMessages:
            prefs?.notifications?.push?.newMessages ??
            DEFAULT_NOTIFICATION_PREFERENCES.notifications.push.newMessages,
          criticalAlerts:
            prefs?.notifications?.push?.criticalAlerts ??
            DEFAULT_NOTIFICATION_PREFERENCES.notifications.push.criticalAlerts,
        },
        inAppSummary:
          prefs?.notifications?.inAppSummary ??
          DEFAULT_NOTIFICATION_PREFERENCES.notifications.inAppSummary,
        granular: mergeGranularPreferences(prefs?.notifications?.granular),
      },
      appearanceTheme:
        prefs?.appearanceTheme ??
        DEFAULT_NOTIFICATION_PREFERENCES.appearanceTheme,
      language: prefs?.language ?? DEFAULT_NOTIFICATION_PREFERENCES.language,
      currency: prefs?.currency ?? DEFAULT_NOTIFICATION_PREFERENCES.currency,
    };
  }

  private shouldDeliverRealtime(
    preferences: UserPreferences,
    type: string,
    urgency?: NotificationUrgency,
  ): boolean {
    if (!preferences.notifications.inAppSummary) {
      return false;
    }

    const resolvedUrgency = urgency ?? resolveUrgency(type);
    const decision = decideDelivery(
      mergeGranularPreferences(preferences.notifications.granular),
      resolveEventType(type),
      'push',
      resolvedUrgency,
    );
    if (decision !== 'send') {
      return false;
    }

    // Critical alerts bypass the legacy per-category switches below.
    if (resolvedUrgency === 'critical') {
      return preferences.notifications.push.criticalAlerts;
    }

    const normalized = type.toLowerCase();

    if (
      normalized.includes('payment') &&
      !preferences.notifications.email.paymentReminders
    ) {
      return false;
    }

    if (
      (normalized.includes('maintenance') || normalized.includes('property')) &&
      !preferences.notifications.email.maintenanceUpdates
    ) {
      return false;
    }

    if (
      normalized.includes('message') &&
      !preferences.notifications.push.newMessages
    ) {
      return false;
    }

    return true;
  }
}
