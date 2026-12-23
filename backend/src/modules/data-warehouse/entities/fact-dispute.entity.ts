import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';
import { DisputeType, DisputeStatus } from '../../disputes/entities/dispute.entity';

/**
 * Dispute fact table - records of disputes and their resolution
 * Links to dimension tables for analysis
 */
@Entity('dw_fact_dispute')
@Index('idx_dw_fact_dispute_date', ['dateKey'])
@Index('idx_dw_fact_dispute_initiator', ['initiatorKey'])
@Index('idx_dw_fact_dispute_property', ['propertyKey'])
@Index('idx_dw_fact_dispute_status', ['status'])
@Index('idx_dw_fact_dispute_type', ['disputeType'])
@Index('idx_dw_fact_dispute_resolved', ['resolvedDateKey'])
export class FactDispute {
  @PrimaryGeneratedColumn()
  disputeFactId: number;

  @Column({ name: 'dispute_id', type: 'varchar' })
  disputeId: string;

  // Foreign keys to dimensions
  @Column({ name: 'date_key', type: 'int' })
  dateKey: number;

  @Column({ name: 'resolved_date_key', type: 'int', nullable: true })
  resolvedDateKey: number | null;

  @Column({ name: 'initiator_key', type: 'varchar' })
  initiatorKey: string;

  @Column({ name: 'resolver_key', type: 'varchar', nullable: true })
  resolverKey: string | null;

  @Column({ name: 'property_key', type: 'varchar', nullable: true })
  propertyKey: string | null;

  @Column({ name: 'location_key', type: 'int', nullable: true })
  locationKey: number | null;

  // Degenerate dimensions
  @Column({ name: 'agreement_id', type: 'varchar' })
  agreementId: string;

  @Column({ name: 'dispute_type', type: 'enum', enum: DisputeType })
  disputeType: DisputeType;

  @Column({ type: 'enum', enum: DisputeStatus })
  status: DisputeStatus;

  @Column({ name: 'arbiter_id', type: 'int', nullable: true })
  arbiterId: number | null;

  // Measures
  @Column({ name: 'requested_amount', type: 'decimal', precision: 12, scale: 2, nullable: true })
  requestedAmount: number | null;

  @Column({ name: 'awarded_amount', type: 'decimal', precision: 12, scale: 2, default: 0 })
  awardedAmount: number;

  @Column({ name: 'votes_favor_landlord', type: 'int', default: 0 })
  votesFavorLandlord: number;

  @Column({ name: 'votes_favor_tenant', type: 'int', default: 0 })
  votesFavorTenant: number;

  @Column({ name: 'evidence_count', type: 'int', default: 0 })
  evidenceCount: number;

  @Column({ name: 'comment_count', type: 'int', default: 0 })
  commentCount: number;

  // Time metrics
  @Column({ name: 'days_to_resolve', type: 'int', nullable: true })
  daysToResolve: number | null;

  @Column({ name: 'hours_to_first_response', type: 'decimal', precision: 10, scale: 2, nullable: true })
  hoursToFirstResponse: number | null;

  @Column({ name: 'escalation_count', type: 'int', default: 0 })
  escalationCount: number;

  // Flags
  @Column({ name: 'is_resolved', type: 'boolean', default: false })
  isResolved: boolean;

  @Column({ name: 'is_sla_breached', type: 'boolean', default: false })
  isSlaBreached: boolean;

  @Column({ name: 'is_escalated', type: 'boolean', default: false })
  isEscalated: boolean;

  @Column({ name: 'is_blockchain_synced', type: 'boolean', default: false })
  isBlockchainSynced: boolean;

  @Column({ name: 'landlord_won', type: 'boolean', nullable: true })
  landlordWon: boolean | null;

  // Timestamps
  @Column({ name: 'dispute_timestamp', type: 'timestamp' })
  disputeTimestamp: Date;

  @Column({ name: 'resolved_timestamp', type: 'timestamp', nullable: true })
  resolvedTimestamp: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
