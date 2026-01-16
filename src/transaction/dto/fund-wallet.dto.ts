import {
  IsUUID,
  IsString,
  IsInt,
  IsPositive,
  IsNotEmpty,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class FundWalletDto {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  @IsUUID()
  @IsNotEmpty()
  userId: string;

  @ApiProperty({ example: 10000, description: 'Amount in cents' })
  @IsInt()
  @IsPositive()
  amount: number;

  @ApiProperty({ example: 'ext_ref_12345' })
  @IsString()
  @IsNotEmpty()
  externalReference: string;
}
