import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { LedgerService } from '../ledger/ledger.service';
import { WalletService } from '../wallet/wallet.service';
import { FundWalletDto } from './dto/fund-wallet.dto';
import { TransferDto } from './dto/transfer.dto';
import { TransactionQueryDto } from './dto/transaction-query.dto';
import { LedgerDirection } from '../common/types';
import { generateUUID } from '../common/utils';
import { LedgerEntry } from '../ledger/entities/ledger-entry.entity';

interface BalanceResult {
  balance: string | null;
}

type TransactionResponse = {
  success: boolean;
  transactionReference: string;
};

@Injectable()
export class TransactionService {
  private readonly logger = new Logger(TransactionService.name);

  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly ledgerService: LedgerService,
    private readonly walletService: WalletService,
  ) {}

  async fundWallet(fundDto: FundWalletDto): Promise<TransactionResponse> {
    const existingEntry =
      await this.ledgerService.findEntryByTransactionReference(
        fundDto.externalReference,
      );

    if (existingEntry) {
      throw new BadRequestException('External reference already used');
    }

    const wallet = await this.walletService.getWalletByUserId(fundDto.userId);

    await this.ledgerService.createEntry(
      wallet.id,
      fundDto.amount,
      LedgerDirection.CREDIT,
      fundDto.externalReference,
    );

    this.logger.log(
      `Funded wallet ${wallet.id} with ${fundDto.amount} via external reference ${fundDto.externalReference}`,
    );

    return {
      success: true,
      transactionReference: fundDto.externalReference,
    };
  }

  async transferFunds(transferDto: TransferDto): Promise<TransactionResponse> {
    const transactionReference = generateUUID();

    const [senderWallet, receiverWallet] = await Promise.all([
      this.walletService.getWalletByUserId(transferDto.senderUserId),
      this.walletService.getWalletByUserId(transferDto.receiverUserId),
    ]);

    if (senderWallet.id === receiverWallet.id) {
      throw new BadRequestException('Cannot transfer to the same wallet');
    }

    const response = await this.dataSource.transaction(async (manager) => {
      const wallets = [senderWallet, receiverWallet].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      await Promise.all(
        wallets.map((w) =>
          manager.query(`SELECT * FROM wallets WHERE id = $1 FOR UPDATE`, [
            w.id,
          ]),
        ),
      );

      const balanceResult: BalanceResult[] = await manager.query(
        `SELECT SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END) as balance
           FROM ledger_entries
           WHERE "walletId" = $1`,
        [senderWallet.id],
      );
      const balance = balanceResult[0] as BalanceResult | null;

      const currentBalance = balance?.balance ? Number(balance.balance) : 0;

      if (currentBalance < transferDto.amount) {
        throw new BadRequestException('Insufficient balance');
      }

      const debitEntry = manager.create(LedgerEntry, {
        walletId: senderWallet.id,
        amount: transferDto.amount,
        direction: LedgerDirection.DEBIT,
        transactionReference,
      });
      await manager.save(LedgerEntry, debitEntry);

      const creditEntry = manager.create(LedgerEntry, {
        walletId: receiverWallet.id,
        amount: transferDto.amount,
        direction: LedgerDirection.CREDIT,
        transactionReference,
      });
      await manager.save(LedgerEntry, creditEntry);

      return {
        success: true,
        transactionReference,
      };
    });

    this.logger.log(
      `Transferred ${transferDto.amount} from wallet ${senderWallet.id} to wallet ${receiverWallet.id} with reference ${transactionReference}`,
    );

    return response;
  }

  async getTransactions(queryDto: TransactionQueryDto) {
    if (queryDto.walletId) {
      const wallet = await this.walletService.getWalletById(queryDto.walletId);
      return this.ledgerService.getEntries(wallet.id, {
        page: queryDto.page || 1,
        limit: queryDto.limit || 10,
      });
    }

    throw new BadRequestException('walletId is required');
  }
}
