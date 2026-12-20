import { Entity, Column, PrimaryColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';
import { UserRole } from '../../users/entities/user.entity';
import { KycStatus } from '../../kyc/kyc-status.enum';

/**
 * User dimension table - denormalized snapshot of user attributes
 * Tracks slowly changing dimensions (SCD Type 2)
 */
@Entity('dw_dim_user')
@Index('idx_dw_dim_user_id', ['userId'])
@Index('idx_dw_dim_user_role', ['role'])
@Index('idx_dw_dim_user_kyc', ['kycStatus'])
@Index('idx_dw_dim_user_current', ['userId', 'isCurrent'])
export class DimUser {
  @PrimaryColumn({ name: 'user_key' })
  userKey: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', nullable: true })
  email: string | null;

  @Column({ name: 'full_name', type: 'varchar', nullable: true })
  fullName: string | null;

  @Column({ type: 'enum', enum: UserRole })
  role: UserRole;

  @Column({
    name: 'kyc_status',
    type: 'enum',
    enum: KycStatus,
  })
  kycStatus: KycStatus;

  @Column({ name: 'email_verified', type: 'boolean' })
  emailVerified: boolean;

  @Column({ name: 'is_active', type: 'boolean' })
  isActive: boolean;

  @Column({ name: 'wallet_address', type: 'varchar', nullable: true })
  walletAddress: string | null;

  @Column({ name: 'preferred_language', type: 'varchar', length: 10 })
  preferredLanguage: string;

  @Column({ type: 'varchar', length: 50 })
  timezone: string;

  @Column({ name: 'registration_date', type: 'date', nullable: true })
  registrationDate: Date | null;

  @Column({ name: 'cohort_month', type: 'varchar', length: 7, nullable: true })
  cohortMonth: string | null; // Format: YYYY-MM

  // SCD Type 2 fields
  @Column({ name: 'valid_from', type: 'timestamp' })
  validFrom: Date;

  @Column({ name: 'valid_to', type: 'timestamp', nullable: true })
  validTo: Date | null;

  @Column({ name: 'is_current', type: 'boolean', default: true })
  isCurrent: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
