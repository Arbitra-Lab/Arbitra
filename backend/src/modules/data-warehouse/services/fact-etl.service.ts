import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan, Between } from 'typeorm';
import { ETLBaseService, ETLResult } from './etl-base.service';
import { ETLWatermark } from '../entities/etl-watermark.entity';
import { FactPayment } from '../entities/fact-payment.entity';
import { FactDispute } from '../entities/fact-dispute.entity';
import { FactBooking } from '../entities/fact-booking.entity';
import { DimUser } from '../entities/dim-user.entity';
import { DimProperty } from '../entities/dim-property.entity';
import { DimLocation } from '../entities/dim-location.entity';
import { DimDate } from '../entities/dim-date.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { Dispute } from '../../disputes/entities/dispute.entity';
import { RentAgreement } from '../../rent/entities/rent-contract.entity';

/**
 * ETL service for loading fact tables
 * Processes transactional data into dimensional model
 */
@Injectable()
export class FactETLService extends ETLBaseService {
  protected readonly logger = new Logger(FactETLService.name);
  protected readonly processName = 'fact_etl';

  constructor(
    @InjectRepository(ETLWatermark)
    watermarkRepository: Repository<ETLWatermark>,
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(Dispute)
    private readonly disputeRepository: Repository<Dispute>,
    @InjectRepository(RentAgreement)
    private readonly agreementRepository: Repository<RentAgreement>,
    @InjectRepository(FactPayment)
    private readonly factPaymentRepository: Repository<FactPayment>,
    @InjectRepository(FactDispute)
    private readonly factDisputeRepository: Repository<FactDispute>,
    @InjectRepository(FactBooking)
    private readonly factBookingRepository: Repository<FactBooking>,
    @InjectRepository(DimUser)
    private readonly dimUserRepository: Repository<DimUser>,
    @InjectRepository(DimProperty)
    private readonly dimPropertyRepository: Repository<DimProperty>,
    @InjectRepository(DimLocation)
    private readonly dimLocationRepository: Repository<DimLocation>,
    @InjectRepository(DimDate)
    private readonly dimDateRepository: Repository<DimDate>,
  ) {
    super(watermarkRepository);
  }

  protected async runETL(
    lastWatermark: Date | null,
    currentWatermark: Date,
  ): Promise<ETLResult> {
    let totalProcessed = 0;
    let totalFailed = 0;

    // Load payment facts
    const paymentResult = await this.loadPaymentFacts(lastWatermark, currentWatermark);
    totalProcessed += paymentResult.processed;
    totalFailed += paymentResult.failed;

    // Load dispute facts
    const disputeResult = await this.loadDisputeFacts(lastWatermark, currentWatermark);
    totalProcessed += disputeResult.processed;
    totalFailed += disputeResult.failed;

    // Load booking facts
    const bookingResult = await this.loadBookingFacts(lastWatermark, currentWatermark);
    totalProcessed += bookingResult.processed;
    totalFailed += bookingResult.failed;

    return {
      success: totalFailed === 0,
      rowsProcessed: totalProcessed,
      rowsFailed: totalFailed,
      executionTimeMs: 0,
    };
  }

  /**
   * Load payment fact table
   */
  private async loadPaymentFacts(
    lastWatermark: Date | null,
    currentWatermark: Date,
  ): Promise<{ processed: number; failed: number }> {
    let processed = 0;
    let failed = 0;

    try {
      const whereCondition = lastWatermark
        ? { createdAt: Between(lastWatermark, currentWatermark) }
        : { createdAt: MoreThan(new Date(0)) };

      const payments = await this.paymentRepository.find({
        where: whereCondition,
        relations: ['user'],
        order: { createdAt: 'ASC' },
      });

      for (const payment of payments) {
        try {
          // Check if already exists
          const existing = await this.factPaymentRepository.findOne({
            where: { paymentId: payment.id },
          });

          if (existing) {
            processed++;
            continue;
          }

          // Get dimension keys
          const userKey = await this.getUserKey(payment.userId, payment.createdAt);
          const dateKey = await this.getDateKey(payment.createdAt);
          const processedDateKey = payment.processedAt
            ? await this.getDateKey(payment.processedAt)
            : null;

          // Calculate metrics
          const netAmount = payment.netAmount || (payment.amount - payment.transactionFee);
          const daysToProcess = payment.processedAt
            ? Math.floor(
                (payment.processedAt.getTime() - payment.createdAt.getTime()) /
                  (1000 * 60 * 60 * 24),
              )
            : null;

          await this.factPaymentRepository.save({
            paymentId: payment.id,
            dateKey,
            processedDateKey,
            userKey,
            propertyKey: null, // Can be enhanced with property relation
            locationKey: null, // Can be enhanced with location relation
            agreementId: payment.agreementId,
            paymentMethod: payment.paymentMethod,
            status: payment.status,
            currency: payment.currency,
            amount: payment.amount,
            transactionFee: payment.transactionFee,
            netAmount,
            refundAmount: payment.refundAmount,
            isRefunded: payment.refundStatus !== 'none',
            isFirstPayment: false, // Can be calculated
            daysToProcess,
            paymentTimestamp: payment.createdAt,
            processedTimestamp: payment.processedAt,
          });

          processed++;
        } catch (error) {
          this.logger.error(
            `Failed to load payment fact for payment ${payment.id}`,
            error,
          );
          failed++;
        }
      }
    } catch (error) {
      this.logger.error('Failed to load payment facts', error);
      throw error;
    }

    return { processed, failed };
  }

  /**
   * Load dispute fact table
   */
  private async loadDisputeFacts(
    lastWatermark: Date | null,
    currentWatermark: Date,
  ): Promise<{ processed: number; failed: number }> {
    let processed = 0;
    let failed = 0;

    try {
      const whereCondition = lastWatermark
        ? { createdAt: Between(lastWatermark, currentWatermark) }
        : { createdAt: MoreThan(new Date(0)) };

      const disputes = await this.disputeRepository.find({
        where: whereCondition,
        relations: ['initiator', 'resolver', 'agreement', 'evidence', 'comments'],
        order: { createdAt: 'ASC' },
      });

      for (const dispute of disputes) {
        try {
          // Check if already exists
          const existing = await this.factDisputeRepository.findOne({
            where: { disputeId: dispute.disputeId },
          });

          if (existing) {
            processed++;
            continue;
          }

          // Get dimension keys
          const initiatorKey = await this.getUserKey(
            dispute.initiatedBy.toString(),
            dispute.createdAt,
          );
          const resolverKey = dispute.resolvedBy
            ? await this.getUserKey(dispute.resolvedBy.toString(), dispute.createdAt)
            : null;
          const dateKey = await this.getDateKey(dispute.createdAt);
          const resolvedDateKey = dispute.resolvedAt
            ? await this.getDateKey(dispute.resolvedAt)
            : null;

          // Calculate metrics
          const daysToResolve = dispute.resolvedAt
            ? Math.floor(
                (dispute.resolvedAt.getTime() - dispute.createdAt.getTime()) /
                  (1000 * 60 * 60 * 24),
              )
            : null;

          const evidenceCount = dispute.evidence?.length || 0;
          const commentCount = dispute.comments?.length || 0;

          await this.factDisputeRepository.save({
            disputeId: dispute.disputeId,
            dateKey,
            resolvedDateKey,
            initiatorKey,
            resolverKey,
            propertyKey: null, // Can be enhanced
            locationKey: null, // Can be enhanced
            agreementId: dispute.agreementId.toString(),
            disputeType: dispute.disputeType,
            status: dispute.status,
            arbiterId: dispute.assignedArbiterId,
            requestedAmount: dispute.requestedAmount,
            awardedAmount: 0, // Can be calculated from resolution
            votesFavorLandlord: dispute.votesFavorLandlord,
            votesFavorTenant: dispute.votesFavorTenant,
            evidenceCount,
            commentCount,
            daysToResolve,
            hoursToFirstResponse: null, // Can be calculated from comments
            escalationCount: dispute.escalationCount,
            isResolved: dispute.status === 'RESOLVED',
            isSlaBreached: !!dispute.slaBreachedAt,
            isEscalated: dispute.escalationCount > 0,
            isBlockchainSynced: !!dispute.blockchainSyncedAt,
            landlordWon: null, // Can be determined from resolution
            disputeTimestamp: dispute.createdAt,
            resolvedTimestamp: dispute.resolvedAt,
          });

          processed++;
        } catch (error) {
          this.logger.error(
            `Failed to load dispute fact for dispute ${dispute.id}`,
            error,
          );
          failed++;
        }
      }
    } catch (error) {
      this.logger.error('Failed to load dispute facts', error);
      throw error;
    }

    return { processed, failed };
  }

  /**
   * Load booking fact table
   */
  private async loadBookingFacts(
    lastWatermark: Date | null,
    currentWatermark: Date,
  ): Promise<{ processed: number; failed: number }> {
    let processed = 0;
    let failed = 0;

    try {
      const whereCondition = lastWatermark
        ? { createdAt: Between(lastWatermark, currentWatermark) }
        : { createdAt: MoreThan(new Date(0)) };

      const agreements = await this.agreementRepository.find({
        where: whereCondition,
        relations: ['property', 'tenant', 'landlord'],
        order: { createdAt: 'ASC' },
      });

      for (const agreement of agreements) {
        try {
          // Check if already exists
          const existing = await this.factBookingRepository.findOne({
            where: { agreementId: agreement.id.toString() },
          });

          if (existing) {
            processed++;
            continue;
          }

          // Get dimension keys
          const tenantKey = await this.getUserKey(
            agreement.tenantId,
            agreement.createdAt,
          );
          const landlordKey = await this.getUserKey(
            agreement.landlordId,
            agreement.createdAt,
          );
          const propertyKey = await this.getPropertyKey(
            agreement.propertyId,
            agreement.createdAt,
          );
          const dateKey = await this.getDateKey(agreement.createdAt);
          const startDateKey = await this.getDateKey(agreement.startDate);
          const endDateKey = agreement.endDate
            ? await this.getDateKey(agreement.endDate)
            : null;

          // Calculate metrics
          const durationDays = agreement.endDate
            ? Math.floor(
                (agreement.endDate.getTime() - agreement.startDate.getTime()) /
                  (1000 * 60 * 60 * 24),
              )
            : 0;
          const durationMonths = durationDays / 30.44;

          await this.factBookingRepository.save({
            agreementId: agreement.id.toString(),
            dateKey,
            startDateKey,
            endDateKey,
            tenantKey,
            landlordKey,
            propertyKey,
            locationKey: null, // Can be enhanced
            status: 'ACTIVE' as any, // Map from agreement status
            bookingSource: null,
            rentAmount: parseFloat(agreement.rentAmount?.toString() || '0'),
            securityDeposit: parseFloat(agreement.securityDeposit?.toString() || '0'),
            agentCommission: 0, // Can be calculated
            platformFee: 0, // Can be calculated
            totalValue: parseFloat(agreement.rentAmount?.toString() || '0'),
            durationDays,
            durationMonths,
            isShortTerm: durationDays < 30,
            isCancelled: false, // Can be determined from status
            isCompleted: false, // Can be determined from status
            hasDispute: false, // Can be determined by joining with disputes
            daysToConfirm: null,
            occupancyRate: null,
            bookingTimestamp: agreement.createdAt,
            startTimestamp: agreement.startDate,
            endTimestamp: agreement.endDate,
          });

          processed++;
        } catch (error) {
          this.logger.error(
            `Failed to load booking fact for agreement ${agreement.id}`,
            error,
          );
          failed++;
        }
      }
    } catch (error) {
      this.logger.error('Failed to load booking facts', error);
      throw error;
    }

    return { processed, failed };
  }

  /**
   * Get user dimension key for a specific date
   */
  private async getUserKey(userId: string, asOfDate: Date): Promise<string> {
    const dimUser = await this.dimUserRepository.findOne({
      where: {
        userId,
        isCurrent: true,
      },
    });

    return dimUser?.userKey || `${userId}_unknown`;
  }

  /**
   * Get property dimension key for a specific date
   */
  private async getPropertyKey(propertyId: string, asOfDate: Date): Promise<string> {
    const dimProperty = await this.dimPropertyRepository.findOne({
      where: {
        propertyId,
        isCurrent: true,
      },
    });

    return dimProperty?.propertyKey || `${propertyId}_unknown`;
  }

  /**
   * Get date dimension key
   */
  private async getDateKey(date: Date): Promise<number> {
    const dateOnly = new Date(date);
    dateOnly.setHours(0, 0, 0, 0);

    const dimDate = await this.dimDateRepository.findOne({
      where: { fullDate: dateOnly },
    });

    return dimDate?.dateKey || 0;
  }
}
