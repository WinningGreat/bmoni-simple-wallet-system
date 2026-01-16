import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  HttpCode,
  HttpStatus,
  Logger,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiHeader } from '@nestjs/swagger';
import { TransactionService } from './transaction.service';
import { FundWalletDto } from './dto/fund-wallet.dto';
import { TransferDto } from './dto/transfer.dto';
import { TransactionQueryDto } from './dto/transaction-query.dto';
import { Idempotency } from '../common/decorators/idempotency.decorator';
import { IdempotencyRequestInterceptor } from '../common/interceptors/idempotency-request.interceptor';
import { IdempotencyResponseInterceptor } from '../common/interceptors/idempotency-response.interceptor';

@ApiTags('transactions')
@Controller('transactions')
export class TransactionsController {
  private readonly logger = new Logger(TransactionsController.name);

  constructor(private readonly transactionService: TransactionService) {}

  @Post('fund')
  @UseInterceptors(
    IdempotencyRequestInterceptor,
    IdempotencyResponseInterceptor,
  )
  @HttpCode(HttpStatus.OK)
  @Idempotency()
  @ApiOperation({ summary: 'Fund a wallet' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Idempotency key for request deduplication',
  })
  @ApiResponse({
    status: 200,
    description: 'Wallet funded successfully',
  })
  @ApiResponse({ status: 400, description: 'Bad request' })
  async fundWallet(@Body() fundDto: FundWalletDto) {
    this.logger.log(
      `Funding wallet for user ${fundDto.userId} with amount ${fundDto.amount}`,
    );
    return this.transactionService.fundWallet(fundDto);
  }

  @Post('transfer')
  @HttpCode(HttpStatus.OK)
  @Idempotency()
  @UseInterceptors(
    IdempotencyRequestInterceptor,
    IdempotencyResponseInterceptor,
  )
  @ApiOperation({ summary: 'Transfer funds between wallets' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Idempotency key for request deduplication',
  })
  @ApiResponse({
    status: 200,
    description: 'Transfer completed successfully',
  })
  @ApiResponse({ status: 400, description: 'Bad request' })
  async transferFunds(@Body() transferDto: TransferDto) {
    this.logger.log(
      `Transferring ${transferDto.amount} from ${transferDto.senderUserId} to ${transferDto.receiverUserId}`,
    );
    return this.transactionService.transferFunds(transferDto);
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get transaction history' })
  @ApiResponse({
    status: 200,
    description: 'Transactions retrieved successfully',
  })
  async getTransactions(@Query() queryDto: TransactionQueryDto) {
    this.logger.log(
      `Getting transactions with query: ${JSON.stringify(queryDto)}`,
    );
    return this.transactionService.getTransactions(queryDto);
  }
}
