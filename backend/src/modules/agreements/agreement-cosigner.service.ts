import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import {
  AgreementCosigner,
  CosignerStatus,
} from './entities/agreement-cosigner.entity';
import { InviteCosignerDto, SignCosignerDto } from './dto/cosigner.dto';
import { RentAgreement } from '../rent/entities/rent-contract.entity';
import { EmailService } from '../notifications/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { User, UserRole } from '../users/entities/user.entity';

/** Invite links stay valid for 14 days and can be re-sent. */
const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
/** At most this many active co-signers per agreement. */
const MAX_COSIGNERS = 3;

export interface CosignerView {
  id: string;
  agreementId: string;
  email: string;
  name: string | null;
  status: CosignerStatus;
  invitedAt: Date;
  lastInvitedAt: Date | null;
  viewedAt: Date | null;
  signedAt: Date | null;
  signerName: string | null;
  inviteExpiresAt: Date;
}

export interface CosignerInviteView {
  cosigner: Pick<
    CosignerView,
    'email' | 'name' | 'status' | 'signedAt' | 'signerName' | 'inviteExpiresAt'
  >;
  agreement: {
    id: string;
    agreementNumber: string | null;
    monthlyRent: number;
    securityDeposit: number;
    startDate: Date | null;
    endDate: Date | null;
    termsAndConditions: string | null;
    status: string;
  };
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Tenant co-signer flow (#573): the tenant invites a guarantor by email, the
 * guarantor opens the link, reviews the agreement and signs it with the same
 * e-signature step, and every party can see the co-signer's status.
 */
@Injectable()
export class AgreementCosignerService {
  private readonly logger = new Logger(AgreementCosignerService.name);

  constructor(
    @InjectRepository(AgreementCosigner)
    private readonly cosignerRepository: Repository<AgreementCosigner>,
    @InjectRepository(RentAgreement)
    private readonly agreementRepository: Repository<RentAgreement>,
    private readonly emailService: EmailService,
    private readonly notificationsService: NotificationsService,
    private readonly configService: ConfigService,
  ) {}

  async list(agreementId: string, user: User): Promise<CosignerView[]> {
    const agreement = await this.getAgreement(agreementId);
    this.assertParticipant(agreement, user);
    const cosigners = await this.cosignerRepository.find({
      where: { agreementId, status: Not(CosignerStatus.REVOKED) },
      order: { createdAt: 'ASC' },
    });
    return cosigners.map((cosigner) => this.toView(cosigner));
  }

  async invite(
    agreementId: string,
    user: User,
    dto: InviteCosignerDto,
  ): Promise<CosignerView> {
    const agreement = await this.getAgreement(agreementId);
    this.assertTenant(agreement, user);

    const email = dto.email.trim().toLowerCase();
    if (user.email && user.email.toLowerCase() === email) {
      throw new BadRequestException('You cannot be your own co-signer');
    }

    const active = await this.cosignerRepository.find({
      where: { agreementId, status: Not(CosignerStatus.REVOKED) },
    });
    if (active.some((cosigner) => cosigner.email === email)) {
      throw new ConflictException('This person has already been invited');
    }
    if (active.length >= MAX_COSIGNERS) {
      throw new BadRequestException(
        `An agreement can have at most ${MAX_COSIGNERS} co-signers`,
      );
    }

    const token = randomBytes(32).toString('hex');
    const now = new Date();
    const cosigner = await this.cosignerRepository.save(
      this.cosignerRepository.create({
        agreementId,
        invitedById: user.id,
        email,
        name: dto.name?.trim() || null,
        status: CosignerStatus.PENDING,
        inviteTokenHash: hashToken(token),
        inviteExpiresAt: new Date(now.getTime() + INVITE_TTL_MS),
        lastInvitedAt: now,
      }),
    );

    await this.sendInvite(cosigner, token, user);
    await this.notifyParties(
      agreement,
      'Co-signer invited',
      `${cosigner.name ?? cosigner.email} was invited to co-sign agreement ${agreement.agreementNumber ?? agreement.id}.`,
      user.id,
    );
    return this.toView(cosigner);
  }

  async resend(
    agreementId: string,
    cosignerId: string,
    user: User,
  ): Promise<CosignerView> {
    const agreement = await this.getAgreement(agreementId);
    this.assertTenant(agreement, user);
    const cosigner = await this.getCosigner(agreementId, cosignerId);
    if (
      cosigner.status === CosignerStatus.SIGNED ||
      cosigner.status === CosignerStatus.REVOKED
    ) {
      throw new BadRequestException(
        `A ${cosigner.status} co-signer cannot be re-invited`,
      );
    }

    // A fresh token invalidates the previous link.
    const token = randomBytes(32).toString('hex');
    const now = new Date();
    cosigner.inviteTokenHash = hashToken(token);
    cosigner.inviteExpiresAt = new Date(now.getTime() + INVITE_TTL_MS);
    cosigner.lastInvitedAt = now;
    if (cosigner.status === CosignerStatus.DECLINED) {
      cosigner.status = CosignerStatus.PENDING;
    }
    await this.cosignerRepository.save(cosigner);
    await this.sendInvite(cosigner, token, user);
    return this.toView(cosigner);
  }

  async revoke(
    agreementId: string,
    cosignerId: string,
    user: User,
  ): Promise<CosignerView> {
    const agreement = await this.getAgreement(agreementId);
    this.assertTenant(agreement, user);
    const cosigner = await this.getCosigner(agreementId, cosignerId);
    if (cosigner.status === CosignerStatus.SIGNED) {
      throw new BadRequestException(
        'A co-signer who has signed cannot be removed',
      );
    }
    cosigner.status = CosignerStatus.REVOKED;
    await this.cosignerRepository.save(cosigner);
    return this.toView(cosigner);
  }

  /** Public: what the co-signer sees when opening the invite link. */
  async getInvite(token: string): Promise<CosignerInviteView> {
    const cosigner = await this.findByToken(token);
    if (cosigner.status === CosignerStatus.PENDING) {
      cosigner.status = CosignerStatus.VIEWED;
      cosigner.viewedAt = new Date();
      await this.cosignerRepository.save(cosigner);
    }
    const agreement = await this.getAgreement(cosigner.agreementId);
    return this.toInviteView(cosigner, agreement);
  }

  /** Public: the co-signer signs with the typed e-signature. */
  async sign(
    token: string,
    dto: SignCosignerDto,
    ip?: string,
  ): Promise<CosignerInviteView> {
    const cosigner = await this.findByToken(token);
    if (cosigner.status === CosignerStatus.SIGNED) {
      throw new ConflictException('This agreement has already been co-signed');
    }
    if (cosigner.status === CosignerStatus.DECLINED) {
      throw new BadRequestException('This invitation was declined');
    }

    cosigner.status = CosignerStatus.SIGNED;
    cosigner.signerName = dto.signerName.trim();
    cosigner.signature = dto.signature.trim();
    cosigner.signedAt = new Date();
    cosigner.signerIp = ip?.slice(0, 64) ?? null;
    await this.cosignerRepository.save(cosigner);

    const agreement = await this.getAgreement(cosigner.agreementId);
    await this.notifyParties(
      agreement,
      'Agreement co-signed',
      `${cosigner.signerName} co-signed agreement ${agreement.agreementNumber ?? agreement.id}.`,
    );
    return this.toInviteView(cosigner, agreement);
  }

  /** Public: the co-signer declines the invitation. */
  async decline(token: string): Promise<CosignerInviteView> {
    const cosigner = await this.findByToken(token);
    if (cosigner.status === CosignerStatus.SIGNED) {
      throw new ConflictException('This agreement has already been co-signed');
    }
    cosigner.status = CosignerStatus.DECLINED;
    await this.cosignerRepository.save(cosigner);

    const agreement = await this.getAgreement(cosigner.agreementId);
    await this.notifyParties(
      agreement,
      'Co-signer declined',
      `${cosigner.name ?? cosigner.email} declined to co-sign agreement ${agreement.agreementNumber ?? agreement.id}.`,
    );
    return this.toInviteView(cosigner, agreement);
  }

  private async findByToken(token: string): Promise<AgreementCosigner> {
    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw new NotFoundException('Invitation not found');
    }
    const cosigner = await this.cosignerRepository.findOne({
      where: { inviteTokenHash: hashToken(token) },
    });
    if (!cosigner || cosigner.status === CosignerStatus.REVOKED) {
      throw new NotFoundException('Invitation not found');
    }
    if (
      cosigner.status !== CosignerStatus.SIGNED &&
      cosigner.inviteExpiresAt.getTime() < Date.now()
    ) {
      throw new GoneException(
        'This invitation has expired. Ask the tenant to send a new one.',
      );
    }
    return cosigner;
  }

  private async getAgreement(id: string): Promise<RentAgreement> {
    const agreement = await this.agreementRepository.findOne({
      where: { id },
    });
    if (!agreement) throw new NotFoundException(`Agreement ${id} not found`);
    return agreement;
  }

  private async getCosigner(
    agreementId: string,
    cosignerId: string,
  ): Promise<AgreementCosigner> {
    const cosigner = await this.cosignerRepository.findOne({
      where: { id: cosignerId, agreementId },
    });
    if (!cosigner) throw new NotFoundException('Co-signer not found');
    return cosigner;
  }

  private isAdmin(user: User): boolean {
    return user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
  }

  private assertTenant(agreement: RentAgreement, user: User): void {
    if (agreement.userId !== user.id && !this.isAdmin(user)) {
      throw new ForbiddenException(
        'Only the tenant can manage co-signers for this agreement',
      );
    }
  }

  private assertParticipant(agreement: RentAgreement, user: User): void {
    const participants = [
      agreement.userId,
      agreement.adminId,
      agreement.agentId,
    ].filter(Boolean);
    if (!participants.includes(user.id) && !this.isAdmin(user)) {
      throw new ForbiddenException('You are not a party to this agreement');
    }
  }

  private async sendInvite(
    cosigner: AgreementCosigner,
    token: string,
    inviter: User,
  ): Promise<void> {
    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    const inviterName =
      [inviter.firstName, inviter.lastName].filter(Boolean).join(' ') ||
      'A tenant';
    try {
      await this.emailService.sendNotificationEmail(
        cosigner.email,
        'You have been asked to co-sign a rental agreement',
        'cosigner-invite',
        {
          title: 'Co-signer invitation',
          message:
            `${inviterName} has asked you to act as co-signer (guarantor) on a rental agreement on Arbitra. ` +
            'Open the link to review the agreement, create your account and sign. The link expires in 14 days.',
          actionUrl: `${frontendUrl}/cosign/${token}`,
          actionText: 'Review and sign',
        },
      );
    } catch (error) {
      this.logger.error(
        `Failed to email co-signer invite ${cosigner.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async notifyParties(
    agreement: RentAgreement,
    title: string,
    message: string,
    exceptUserId?: string,
  ): Promise<void> {
    const recipients = [
      ...new Set(
        [agreement.userId, agreement.adminId, agreement.agentId].filter(
          (id): id is string => Boolean(id) && id !== exceptUserId,
        ),
      ),
    ];
    await Promise.all(
      recipients.map((userId) =>
        this.notificationsService
          .notify(userId, title, message, 'agreement_cosigner')
          .catch((error: unknown) =>
            this.logger.warn(
              `Could not notify ${userId}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
          ),
      ),
    );
  }

  private toView(cosigner: AgreementCosigner): CosignerView {
    return {
      id: cosigner.id,
      agreementId: cosigner.agreementId,
      email: cosigner.email,
      name: cosigner.name,
      status: cosigner.status,
      invitedAt: cosigner.createdAt,
      lastInvitedAt: cosigner.lastInvitedAt,
      viewedAt: cosigner.viewedAt,
      signedAt: cosigner.signedAt,
      signerName: cosigner.signerName,
      inviteExpiresAt: cosigner.inviteExpiresAt,
    };
  }

  private toInviteView(
    cosigner: AgreementCosigner,
    agreement: RentAgreement,
  ): CosignerInviteView {
    return {
      cosigner: {
        email: cosigner.email,
        name: cosigner.name,
        status: cosigner.status,
        signedAt: cosigner.signedAt,
        signerName: cosigner.signerName,
        inviteExpiresAt: cosigner.inviteExpiresAt,
      },
      agreement: {
        id: agreement.id,
        agreementNumber: agreement.agreementNumber ?? null,
        monthlyRent: Number(agreement.monthlyRent),
        securityDeposit: Number(agreement.securityDeposit),
        startDate: agreement.startDate,
        endDate: agreement.endDate,
        termsAndConditions: agreement.termsAndConditions ?? null,
        status: agreement.status,
      },
    };
  }
}
