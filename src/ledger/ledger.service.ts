import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LedgerEntry } from './entities/ledger-entry.entity';
import {
  LedgerDirection,
  PaginationOptions,
  PaginatedResult,
} from '../common/types';

interface BalanceResult {
  balance: string | null;
}

@Injectable()
export class LedgerService {
  constructor(
    @InjectRepository(LedgerEntry)
    private readonly ledgerEntryRepository: Repository<LedgerEntry>,
  ) {}

  async createEntry(
    walletId: string,
    amount: number,
    direction: LedgerDirection,
    transactionReference: string,
  ): Promise<LedgerEntry> {
    const entry = this.ledgerEntryRepository.create({
      walletId,
      amount,
      direction,
      transactionReference,
    });

    return this.ledgerEntryRepository.save(entry);
  }

  async calculateBalance(walletId: string): Promise<number> {
    const result = (await this.ledgerEntryRepository
      .createQueryBuilder('entry')
      .select(
        `SUM(CASE WHEN entry.direction = 'credit' THEN entry.amount ELSE -entry.amount END)`,
        'balance',
      )
      .where('entry.walletId = :walletId', { walletId })
      .getRawOne()) as BalanceResult | null;

    return result?.balance ? Number(result.balance) : 0;
  }

  async getEntries(
    walletId: string,
    options: PaginationOptions,
  ): Promise<PaginatedResult<LedgerEntry>> {
    const { page, limit } = options;
    const skip = (page - 1) * limit;

    const [data, total] = await this.ledgerEntryRepository.findAndCount({
      where: { walletId },
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getEntriesByTransactionReference(
    transactionReference: string,
  ): Promise<LedgerEntry[]> {
    return this.ledgerEntryRepository.find({
      where: { transactionReference },
      order: { createdAt: 'ASC' },
    });
  }

  async findEntryByTransactionReference(
    transactionReference: string,
  ): Promise<LedgerEntry | null> {
    return this.ledgerEntryRepository.findOne({
      where: { transactionReference },
    });
  }
}
