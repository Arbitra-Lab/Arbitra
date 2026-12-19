import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  LedgerEntry,
  LedgerOperationType,
} from '../payments/entities/ledger-entry.entity';
import { Payment } from '../payments/entities/payment.entity';
import {
  PaymentInterval,
  PaymentSchedule,
} from '../payments/entities/payment-schedule.entity';
import { calculateNextRunAt } from '../payments/payment.helpers';
import { RentAgreement } from '../rent/entities/rent-contract.entity';
import { Property } from '../properties/entities/property.entity';
import {
  RevenueRecognitionEntry,
  RevenueRecognitionMethod,
  RevenueType,
} from './entities/revenue-recognition-entry.entity';
import { RevenueRecognitionLine } from './entities/revenue-recognition-line.entity';
import { generateRatableSchedule, monthKey } from './revenue.helpers';

export const FEES_REVENUE_ACCOUNT_ID = 'fees:revenue';

interface Classification {
  revenueType: RevenueType;
  recognitionMethod: RevenueRecognitionMethod;
  serviceDeliveryDate: Date | null;
  termStartDate: Date | null;
  termEndDate: Date | null;
}

export interface RecognitionSweepResult {
  candidates: number;
  recognized: number;
  skipped: number;
}

@Injectable()
export class RevenueRecognitionService {
  private readonly logger = new Logger(RevenueRecognitionService.name);

  constructor(
    @InjectRepository(RevenueRecognitionEntry)
    private readonly entryRepository: Repository<RevenueRecognitionEntry>,
    @InjectRepository(RevenueRecognitionLine)
    private readonly lineRepository: Repository<RevenueRecognitionLine>,
    @InjectRepository(LedgerEntry)
    private readonly ledgerEntryRepository: Repository<LedgerEntry>,
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(PaymentSchedule)
    private readonly paymentScheduleRepository: Repository<PaymentSchedule>,
    @InjectRepository(RentAgreement)
    private readonly rentAgreementRepository: Repository<RentAgreement>,
    @InjectRepository(Property)
    private readonly propertyRepository: Repository<Property>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Finds `fees:revenue` ledger captures that have not yet been recognized and
   * recognizes each one. Safe to re-run at any time — payments already recognized
   * are skipped via the unique `payment_id` constraint on the entry table.
   */
  async recognizePending(limit = 200): Promise<RecognitionSweepResult> {
    const candidates = await this.ledgerEntryRepository
      .createQueryBuilder('entry')
      .where('entry.accountId = :accountId', {
        accountId: FEES_REVENUE_ACCOUNT_ID,
      })
      .andWhere('entry.operationType = :operationType', {
        operationType: LedgerOperationType.CAPTURE,
      })
      .andWhere('entry.paymentId IS NOT NULL')
      .andWhere(
        `entry.paymentId NOT IN (SELECT "payment_id" FROM revenue_recognition_entries)`,
      )
      .orderBy('entry.createdAt', 'ASC')
      .take(limit)
      .getMany();

    let recognized = 0;
    let skipped = 0;

    for (const ledgerEntry of candidates) {
      const result = await this.recognizeLedgerEntry(ledgerEntry);
      if (result) {
        recognized += 1;
      } else {
        skipped += 1;
      }
    }

    return { candidates: candidates.length, recognized, skipped };
  }

  async recognizeLedgerEntry(
    ledgerEntry: LedgerEntry,
  ): Promise<RevenueRecognitionEntry | null> {
    if (!ledgerEntry.paymentId) {
      return null;
    }

    const existing = await this.entryRepository.findOne({
      where: { paymentId: ledgerEntry.paymentId },
    });
    if (existing) {
      return existing;
    }

    const payment = await this.paymentRepository.findOne({
      where: { id: ledgerEntry.paymentId },
    });
    const amount = Number(ledgerEntry.amount);

    if (!payment || !(amount > 0)) {
      return null;
    }

    const classification = await this.classify(payment);
    const region = await this.resolveRegion(payment);

    return this.persistRecognition({
      payment,
      ledgerEntry,
      amount,
      region,
      classification,
    });
  }

  private async persistRecognition(params: {
    payment: Payment;
    ledgerEntry: LedgerEntry;
    amount: number;
    region: string;
    classification: Classification;
  }): Promise<RevenueRecognitionEntry> {
    const { payment, ledgerEntry, amount, region, classification } = params;

    return this.dataSource.transaction(async (manager) => {
      const entry = manager.create(RevenueRecognitionEntry, {
        paymentId: payment.id,
        ledgerEntryId: ledgerEntry.id,
        revenueType: classification.revenueType,
        recognitionMethod: classification.recognitionMethod,
        totalAmount: amount,
        currency: payment.currency,
        region,
        serviceDeliveryDate: classification.serviceDeliveryDate,
        termStartDate: classification.termStartDate,
        termEndDate: classification.termEndDate,
      });
      const savedEntry = await manager.save(RevenueRecognitionEntry, entry);

      const periods =
        classification.recognitionMethod === RevenueRecognitionMethod.RATABLE
          ? generateRatableSchedule(
              classification.termStartDate!,
              classification.termEndDate!,
              amount,
            )
          : [
              {
                periodMonth: monthKey(classification.serviceDeliveryDate!),
                amount,
              },
            ];

      const lines = periods.map((period) =>
        manager.create(RevenueRecognitionLine, {
          entryId: savedEntry.id,
          periodMonth: period.periodMonth,
          amount: period.amount,
          revenueType: classification.revenueType,
          region,
          currency: payment.currency,
          recognizedAt:
            classification.recognitionMethod ===
            RevenueRecognitionMethod.RATABLE
              ? new Date(`${period.periodMonth}T00:00:00.000Z`)
              : classification.serviceDeliveryDate!,
        }),
      );
      await manager.save(RevenueRecognitionLine, lines);

      this.logger.log(
        `Recognized ${classification.recognitionMethod} revenue for payment ${payment.id}: ` +
          `${amount} ${payment.currency} (${classification.revenueType}, ${lines.length} period(s))`,
      );

      return savedEntry;
    });
  }

  private async classify(payment: Payment): Promise<Classification> {
    const serviceDeliveryDate = payment.processedAt ?? payment.createdAt;
    const flow = payment.metadata?.flow;

    if (payment.notes === 'Recurring payment') {
      const schedule = await this.findScheduleForPayment(payment);
      const termStartDate = serviceDeliveryDate;
      const termEndDate = calculateNextRunAt(
        termStartDate,
        schedule?.interval ?? PaymentInterval.MONTHLY,
      );
      return {
        revenueType: RevenueType.SUBSCRIPTION,
        recognitionMethod: RevenueRecognitionMethod.RATABLE,
        serviceDeliveryDate: null,
        termStartDate,
        termEndDate,
      };
    }

    if (typeof flow === 'string' && flow.includes('escrow')) {
      return {
        revenueType: RevenueType.ESCROW,
        recognitionMethod: RevenueRecognitionMethod.POINT_IN_TIME,
        serviceDeliveryDate,
        termStartDate: null,
        termEndDate: null,
      };
    }

    if (flow === 'rent') {
      return {
        revenueType: RevenueType.RENT,
        recognitionMethod: RevenueRecognitionMethod.POINT_IN_TIME,
        serviceDeliveryDate,
        termStartDate: null,
        termEndDate: null,
      };
    }

    return {
      revenueType: RevenueType.COMMISSION,
      recognitionMethod: RevenueRecognitionMethod.POINT_IN_TIME,
      serviceDeliveryDate,
      termStartDate: null,
      termEndDate: null,
    };
  }

  private async findScheduleForPayment(
    payment: Payment,
  ): Promise<PaymentSchedule | null> {
    return this.paymentScheduleRepository.findOne({
      where: payment.agreementId
        ? { userId: payment.userId, agreementId: payment.agreementId }
        : { userId: payment.userId },
      order: { updatedAt: 'DESC' },
    });
  }

  private async resolveRegion(payment: Payment): Promise<string> {
    if (!payment.agreementId) {
      return 'unknown';
    }

    try {
      const agreement = await this.rentAgreementRepository.findOne({
        where: { id: payment.agreementId },
      });
      if (!agreement?.propertyId) {
        return 'unknown';
      }

      const property = await this.propertyRepository.findOne({
        where: { id: agreement.propertyId },
      });
      return property?.state || property?.country || 'unknown';
    } catch {
      return 'unknown';
    }
  }
}
