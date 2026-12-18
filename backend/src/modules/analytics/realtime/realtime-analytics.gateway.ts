import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Repository } from 'typeorm';
import { JwtPayload } from '../../auth/strategies/jwt.strategy';
import { User, UserRole } from '../../users/entities/user.entity';
import { ANALYTICS_SNAPSHOT_CHANNEL } from './analytics-event.types';
import { RealtimeAnalyticsService } from './realtime-analytics.service';
import { RealtimeMetricsSnapshot } from './realtime-metrics.types';

const DASHBOARD_ROOM = 'analytics:dashboard';
const SNAPSHOT_EVENT = 'analytics:snapshot';

const PRIVILEGED_ROLES = new Set<UserRole>([
  UserRole.ADMIN,
  UserRole.SUPER_ADMIN,
]);

/**
 * Streams real-time metric snapshots to privileged dashboard clients over
 * Socket.IO. On connect an authenticated admin immediately receives the current
 * snapshot, then every refresh the ingestion service publishes is broadcast to
 * the shared dashboard room. End-to-end latency is bounded by the service's
 * flush interval — comfortably under the 5s target.
 */
@WebSocketGateway({
  namespace: '/analytics',
  cors: true,
})
export class RealtimeAnalyticsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(RealtimeAnalyticsGateway.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly realtimeService: RealtimeAnalyticsService,
  ) {}

  async handleConnection(socket: Socket): Promise<void> {
    try {
      const authorized = await this.resolveAuthorizedAdmin(socket);
      if (!authorized) {
        this.logger.warn(
          `Analytics socket rejected (unauthenticated or non-admin): ${socket.id}`,
        );
        socket.disconnect();
        return;
      }

      socket.data.userId = authorized;
      socket.join(DASHBOARD_ROOM);

      // Prime the dashboard with the latest view so it isn't blank until the
      // next refresh tick.
      socket.emit(SNAPSHOT_EVENT, this.realtimeService.getSnapshot());
      this.logger.log(
        `Analytics dashboard connected: ${socket.id} | admin: ${authorized}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Analytics handleConnection error: ${message}`);
      socket.disconnect();
    }
  }

  handleDisconnect(socket: Socket): void {
    this.logger.log(`Analytics dashboard disconnected: ${socket.id}`);
  }

  @OnEvent(ANALYTICS_SNAPSHOT_CHANNEL, { async: false })
  broadcastSnapshot(snapshot: RealtimeMetricsSnapshot): void {
    // `server` is undefined until the gateway is initialised (e.g. in tests
    // with websockets disabled); guard so ingestion never crashes on emit.
    this.server?.to(DASHBOARD_ROOM).emit(SNAPSHOT_EVENT, snapshot);
  }

  private async resolveAuthorizedAdmin(
    socket: Socket,
  ): Promise<string | null> {
    const secret = this.configService.get<string>('JWT_SECRET');
    if (!secret) {
      this.logger.error('JWT_SECRET is not configured for analytics socket auth');
      return null;
    }

    const handshakeToken =
      (socket.handshake.auth?.token as string | undefined) ||
      socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');

    if (!handshakeToken) {
      return null;
    }

    const payload = await this.jwtService.verifyAsync<JwtPayload>(
      handshakeToken,
      { secret },
    );

    if (!payload.sub || payload.type !== 'access') {
      return null;
    }

    const user = await this.userRepository.findOne({
      where: { id: payload.sub, isActive: true },
      select: ['id', 'role'],
    });

    if (!user || !PRIVILEGED_ROLES.has(user.role)) {
      return null;
    }

    return user.id;
  }
}
