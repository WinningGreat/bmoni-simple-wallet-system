import { Module } from '@nestjs/common';
import { TransactionService } from './transaction.service';
import { TransactionsController } from './transaction.controller';
import { LedgerModule } from '../ledger/ledger.module';
import { WalletModule } from '../wallet/wallet.module';
import { IdempotencyModule } from '../idempotency/idempotency.module';

@Module({
  imports: [LedgerModule, WalletModule, IdempotencyModule],
  controllers: [TransactionsController],
  providers: [TransactionService],
  exports: [TransactionService],
})
export class TransactionModule {}
