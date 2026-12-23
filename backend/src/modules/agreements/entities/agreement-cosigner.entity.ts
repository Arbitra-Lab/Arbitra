import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum CosignerStatus {
  PENDING = 'pending',
  VIEWED = 'viewed',
  SIGNED = 'signed',
  DECLINED = 'declined',
  REVOKED = 'revoked',
}

/**
 * A co-signer (guarantor) invited by the tenant to sign a rent agreement
 * (#573). The invite link carries a random token; only its SHA-256 hash is
 * stored.
 */
@Entity('agreement_cosigners')
export class AgreementCosigner {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  agreementId: string;

  /** Tenant who sent the invite. */
  @Column({ type: 'uuid' })
  invitedById: string;

  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  name: string | null;

  @Column({ type: 'varchar', length: 20, default: CosignerStatus.PENDING })
  status: CosignerStatus;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64 })
  inviteTokenHash: string;

  @Column({ type: 'timestamp' })
  inviteExpiresAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  lastInvitedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  viewedAt: Date | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  signerName: string | null;

  /** Typed e-signature, as captured by the e-signature component. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  signature: string | null;

  @Column({ type: 'timestamp', nullable: true })
  signedAt: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  signerIp: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
