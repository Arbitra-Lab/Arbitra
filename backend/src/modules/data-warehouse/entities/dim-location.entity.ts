import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

/**
 * Location dimension table for geographic analysis
 * Hierarchical structure: Country > State/Region > City
 */
@Entity('dw_dim_location')
@Index('idx_dw_dim_location_city', ['city', 'state', 'country'], { unique: true })
@Index('idx_dw_dim_location_state', ['state', 'country'])
@Index('idx_dw_dim_location_country', ['country'])
export class DimLocation {
  @PrimaryGeneratedColumn()
  locationKey: number;

  @Column({ type: 'varchar' })
  city: string;

  @Column({ type: 'varchar' })
  state: string;

  @Column({ type: 'varchar' })
  country: string;

  @Column({ name: 'country_code', type: 'varchar', length: 3, nullable: true })
  countryCode: string | null;

  @Column({ name: 'postal_code', type: 'varchar', nullable: true })
  postalCode: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  latitude: number | null;

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  longitude: number | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  timezone: string | null;

  @Column({ type: 'int', nullable: true })
  population: number | null;

  @Column({ name: 'is_metro', type: 'boolean', default: false })
  isMetro: boolean;

  @Column({ type: 'varchar', length: 50, nullable: true })
  region: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
