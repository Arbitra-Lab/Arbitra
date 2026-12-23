import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Equals,
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class InviteCosignerDto {
  @ApiProperty({ example: 'guarantor@example.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional({ example: 'Ada Lovelace' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;
}

export class SignCosignerDto {
  @ApiProperty({ example: 'Ada Lovelace' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  signerName: string;

  @ApiProperty({
    example: 'Ada Lovelace',
    description: 'Typed legal name used as the electronic signature',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  signature: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  @Equals(true, { message: 'You must accept the agreement terms' })
  acceptedTerms: boolean;
}
