import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan } from 'typeorm';
import { ETLBaseService, ETLResult } from './etl-base.service';
import { ETLWatermark } from '../entities/etl-watermark.entity';
import { DimUser } from '../entities/dim-user.entity';
import { DimProperty } from '../entities/dim-property.entity';
import { DimLocation } from '../entities/dim-location.entity';
import { User } from '../../users/entities/user.entity';
import { Property } from '../../properties/entities/property.entity';
import { v4 as uuidv4 } from 'uuid';

/**
 * ETL service for loading dimension tables
 * Implements SCD Type 2 (Slowly Changing Dimensions)
 */
@Injectable()
export class DimensionETLService extends ETLBaseService {
  protected readonly logger = new Logger(DimensionETLService.name);
  protected readonly processName = 'dimension_etl';

  constructor(
    @InjectRepository(ETLWatermark)
    watermarkRepository: Repository<ETLWatermark>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Property)
    private readonly propertyRepository: Repository<Property>,
    @InjectRepository(DimUser)
    private readonly dimUserRepository: Repository<DimUser>,
    @InjectRepository(DimProperty)
    private readonly dimPropertyRepository: Repository<DimProperty>,
    @InjectRepository(DimLocation)
    private readonly dimLocationRepository: Repository<DimLocation>,
  ) {
    super(watermarkRepository);
  }

  protected async runETL(
    lastWatermark: Date | null,
    currentWatermark: Date,
  ): Promise<ETLResult> {
    let totalProcessed = 0;
    let totalFailed = 0;

    // Load users
    const userResult = await this.loadUserDimension(lastWatermark);
    totalProcessed += userResult.processed;
    totalFailed += userResult.failed;

    // Load properties
    const propertyResult = await this.loadPropertyDimension(lastWatermark);
    totalProcessed += propertyResult.processed;
    totalFailed += propertyResult.failed;

    // Load locations (derived from properties)
    const locationResult = await this.loadLocationDimension();
    totalProcessed += locationResult.processed;
    totalFailed += locationResult.failed;

    return {
      success: totalFailed === 0,
      rowsProcessed: totalProcessed,
      rowsFailed: totalFailed,
      executionTimeMs: 0,
    };
  }

  /**
   * Load user dimension with SCD Type 2
   */
  private async loadUserDimension(
    lastWatermark: Date | null,
  ): Promise<{ processed: number; failed: number }> {
    let processed = 0;
    let failed = 0;

    try {
      const whereCondition = lastWatermark
        ? { updatedAt: MoreThan(lastWatermark) }
        : {};

      const users = await this.userRepository.find({
        where: whereCondition,
        order: { updatedAt: 'ASC' },
      });

      for (const user of users) {
        try {
          // Check if user already exists in dimension
          const existingDim = await this.dimUserRepository.findOne({
            where: { userId: user.id, isCurrent: true },
          });

          if (existingDim) {
            // Check if attributes have changed
            if (this.hasUserChanged(existingDim, user)) {
              // Close current record
              existingDim.isCurrent = false;
              existingDim.validTo = new Date();
              await this.dimUserRepository.save(existingDim);

              // Create new record
              await this.createUserDimension(user);
            }
          } else {
            // New user, create dimension record
            await this.createUserDimension(user);
          }

          processed++;
        } catch (error) {
          this.logger.error(
            `Failed to load user dimension for user ${user.id}`,
            error,
          );
          failed++;
        }
      }
    } catch (error) {
      this.logger.error('Failed to load user dimension', error);
      throw error;
    }

    return { processed, failed };
  }

  /**
   * Create a new user dimension record
   */
  private async createUserDimension(user: User): Promise<void> {
    const cohortMonth = user.createdAt
      ? `${user.createdAt.getFullYear()}-${String(user.createdAt.getMonth() + 1).padStart(2, '0')}`
      : null;

    await this.dimUserRepository.save({
      userKey: `${user.id}_${Date.now()}`,
      userId: user.id,
      email: user.email,
      fullName: user.firstName && user.lastName
        ? `${user.firstName} ${user.lastName}`
        : null,
      role: user.role,
      kycStatus: user.kycStatus,
      emailVerified: user.emailVerified,
      isActive: user.isActive,
      walletAddress: user.walletAddress,
      preferredLanguage: user.preferredLanguage,
      timezone: user.timezone,
      registrationDate: user.createdAt,
      cohortMonth,
      validFrom: new Date(),
      validTo: null,
      isCurrent: true,
    });
  }

  /**
   * Check if user attributes have changed
   */
  private hasUserChanged(dimUser: DimUser, user: User): boolean {
    return (
      dimUser.role !== user.role ||
      dimUser.kycStatus !== user.kycStatus ||
      dimUser.emailVerified !== user.emailVerified ||
      dimUser.isActive !== user.isActive ||
      dimUser.walletAddress !== user.walletAddress
    );
  }

  /**
   * Load property dimension with SCD Type 2
   */
  private async loadPropertyDimension(
    lastWatermark: Date | null,
  ): Promise<{ processed: number; failed: number }> {
    let processed = 0;
    let failed = 0;

    try {
      const whereCondition = lastWatermark
        ? { updatedAt: MoreThan(lastWatermark) }
        : {};

      const properties = await this.propertyRepository.find({
        where: whereCondition,
        order: { updatedAt: 'ASC' },
      });

      for (const property of properties) {
        try {
          // Check if property already exists in dimension
          const existingDim = await this.dimPropertyRepository.findOne({
            where: { propertyId: property.id, isCurrent: true },
          });

          if (existingDim) {
            // Check if attributes have changed
            if (this.hasPropertyChanged(existingDim, property)) {
              // Close current record
              existingDim.isCurrent = false;
              existingDim.validTo = new Date();
              await this.dimPropertyRepository.save(existingDim);

              // Create new record
              await this.createPropertyDimension(property);
            }
          } else {
            // New property, create dimension record
            await this.createPropertyDimension(property);
          }

          processed++;
        } catch (error) {
          this.logger.error(
            `Failed to load property dimension for property ${property.id}`,
            error,
          );
          failed++;
        }
      }
    } catch (error) {
      this.logger.error('Failed to load property dimension', error);
      throw error;
    }

    return { processed, failed };
  }

  /**
   * Create a new property dimension record
   */
  private async createPropertyDimension(property: Property): Promise<void> {
    await this.dimPropertyRepository.save({
      propertyKey: `${property.id}_${Date.now()}`,
      propertyId: property.id,
      title: property.title,
      type: property.type,
      status: property.status,
      city: property.city,
      state: property.state,
      country: property.country,
      postalCode: property.postalCode,
      bedrooms: property.bedrooms,
      bathrooms: property.bathrooms,
      area: property.area,
      isFurnished: property.isFurnished,
      hasParking: property.hasParking,
      petsAllowed: property.petsAllowed,
      rentalMode: property.rentalMode,
      ownerId: property.ownerId,
      listingDate: property.createdAt,
      totalBookings: 0,
      avgRating: null,
      validFrom: new Date(),
      validTo: null,
      isCurrent: true,
    });
  }

  /**
   * Check if property attributes have changed
   */
  private hasPropertyChanged(dimProperty: DimProperty, property: Property): boolean {
    return (
      dimProperty.type !== property.type ||
      dimProperty.status !== property.status ||
      dimProperty.city !== property.city ||
      dimProperty.state !== property.state ||
      dimProperty.country !== property.country ||
      dimProperty.rentalMode !== property.rentalMode
    );
  }

  /**
   * Load location dimension from unique property locations
   */
  private async loadLocationDimension(): Promise<{ processed: number; failed: number }> {
    let processed = 0;
    let failed = 0;

    try {
      // Get unique locations from properties
      const locations = await this.propertyRepository
        .createQueryBuilder('property')
        .select('DISTINCT property.city', 'city')
        .addSelect('property.state', 'state')
        .addSelect('property.country', 'country')
        .addSelect('property.postalCode', 'postalCode')
        .addSelect('AVG(property.latitude)', 'latitude')
        .addSelect('AVG(property.longitude)', 'longitude')
        .where('property.city IS NOT NULL')
        .andWhere('property.state IS NOT NULL')
        .andWhere('property.country IS NOT NULL')
        .groupBy('property.city')
        .addGroupBy('property.state')
        .addGroupBy('property.country')
        .addGroupBy('property.postalCode')
        .getRawMany();

      for (const location of locations) {
        try {
          // Check if location already exists
          const existingLocation = await this.dimLocationRepository.findOne({
            where: {
              city: location.city,
              state: location.state,
              country: location.country,
            },
          });

          if (!existingLocation) {
            await this.dimLocationRepository.save({
              city: location.city,
              state: location.state,
              country: location.country,
              postalCode: location.postalCode,
              latitude: location.latitude ? parseFloat(location.latitude) : null,
              longitude: location.longitude ? parseFloat(location.longitude) : null,
              countryCode: this.getCountryCode(location.country),
              timezone: null,
              population: null,
              isMetro: false,
              region: null,
            });
          }

          processed++;
        } catch (error) {
          this.logger.error(
            `Failed to load location dimension for ${location.city}, ${location.state}`,
            error,
          );
          failed++;
        }
      }
    } catch (error) {
      this.logger.error('Failed to load location dimension', error);
      throw error;
    }

    return { processed, failed };
  }

  /**
   * Get country code from country name (simple mapping)
   */
  private getCountryCode(country: string): string | null {
    const countryMap: Record<string, string> = {
      'United States': 'USA',
      'Nigeria': 'NGA',
      'United Kingdom': 'GBR',
      'Canada': 'CAN',
      // Add more as needed
    };

    return countryMap[country] || null;
  }
}
