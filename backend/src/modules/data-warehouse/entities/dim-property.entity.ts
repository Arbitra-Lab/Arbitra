import { Entity, Column, PrimaryColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';
import { PropertyType, ListingStatus, PropertyRentalMode } from '../../properties/entities/property.entity';

/**
 * Property dimension table - denormalized snapshot of property attributes
 * Tracks slowly changing dimensions (SCD Type 2)
 */
@Entity('dw_dim_property')
@Index('idx_dw_dim_property_id', ['propertyId'])
@Index('idx_dw_dim_property_type', ['type'])
@Index('idx_dw_dim_property_status', ['status'])
@Index('idx_dw_dim_property_location', ['city', 'state', 'country'])
@Index('idx_dw_dim_property_current', ['propertyId', 'isCurrent'])
export class DimProperty {
  @PrimaryColumn({ name: 'property_key' })
  propertyKey: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'enum', enum: PropertyType })
  type: PropertyType;

  @Column({ type: 'enum', enum: ListingStatus })
  status: ListingStatus;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'varchar', nullable: true })
  state: string | null;

  @Column({ type: 'varchar', nullable: true })
  country: string | null;

  @Column({ name: 'postal_code', type: 'varchar', nullable: true })
  postalCode: string | null;

  @Column({ type: 'int', nullable: true })
  bedrooms: number | null;

  @Column({ type: 'int', nullable: true })
  bathrooms: number | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  area: number | null;

  @Column({ name: 'is_furnished', type: 'boolean' })
  isFurnished: boolean;

  @Column({ name: 'has_parking', type: 'boolean' })
  hasParking: boolean;

  @Column({ name: 'pets_allowed', type: 'boolean' })
  petsAllowed: boolean;

  @Column({
    name: 'rental_mode',
    type: 'enum',
    enum: PropertyRentalMode,
  })
  rentalMode: PropertyRentalMode;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId: string;

  @Column({ name: 'listing_date', type: 'date', nullable: true })
  listingDate: Date | null;

  // Aggregated metrics (snapshot)
  @Column({ name: 'total_bookings', type: 'int', default: 0 })
  totalBookings: number;

  @Column({ name: 'avg_rating', type: 'decimal', precision: 3, scale: 2, nullable: true })
  avgRating: number | null;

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
