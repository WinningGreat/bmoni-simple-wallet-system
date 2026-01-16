import {
  IsUUID,
  IsInt,
  IsPositive,
  IsNotEmpty,
  Validate,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEqualConstraint } from '../../common/validators';

export class TransferDto {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  @IsUUID()
  @IsNotEmpty()
  senderUserId: string;

  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174001' })
  @IsUUID()
  @IsNotEmpty()
  @Validate(IsNotEqualConstraint, ['senderUserId'])
  receiverUserId: string;

  @ApiProperty({ example: 5000, description: 'Amount in cents' })
  @IsInt()
  @IsPositive()
  amount: number;
}
