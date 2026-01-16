import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { Wallet } from './entities/wallet.entity';
import { LedgerService } from '../ledger/ledger.service';

@Injectable()
export class WalletService {
  constructor(
    @InjectRepository(Wallet)
    private readonly walletRepository: Repository<Wallet>,
    private readonly ledgerService: LedgerService,
  ) {}

  async createWallet(userId: string, manager?: EntityManager): Promise<Wallet> {
    const repository = manager
      ? manager.getRepository(Wallet)
      : this.walletRepository;

    const existingWallet = await repository.findOne({
      where: { userId },
    });

    if (existingWallet) {
      throw new BadRequestException('Wallet already exists for this user');
    }

    const wallet = repository.create({ userId });
    try {
      return await repository.save(wallet);
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const driverError = (
        error as { driverError?: { code?: string; message?: string } }
      )?.driverError;
      const errorCode = (error as { code?: string })?.code || driverError?.code;

      if (
        errorCode === '23503' ||
        errorMessage.includes('foreign key') ||
        errorMessage.includes('violates foreign key constraint') ||
        errorMessage.includes(
          'insert or update on table "wallets" violates foreign key constraint',
        ) ||
        driverError?.message?.includes('foreign key') ||
        driverError?.message?.includes('violates foreign key constraint')
      ) {
        throw new NotFoundException(`User with ID ${userId} not found`);
      }
      throw error;
    }
  }

  async getWalletByUserId(userId: string): Promise<Wallet> {
    let wallet = await this.walletRepository.findOne({
      where: { userId },
    });

    if (!wallet) {
      try {
        wallet = this.walletRepository.create({ userId });
        wallet = await this.walletRepository.save(wallet);
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        const driverError = (
          error as { driverError?: { code?: string; message?: string } }
        )?.driverError;
        const errorCode =
          (error as { code?: string })?.code || driverError?.code;

        if (
          errorCode === '23503' ||
          errorMessage.includes('foreign key') ||
          errorMessage.includes('violates foreign key constraint') ||
          errorMessage.includes(
            'insert or update on table "wallets" violates foreign key constraint',
          ) ||
          driverError?.code === '23503' ||
          driverError?.message?.includes('foreign key') ||
          driverError?.message?.includes('violates foreign key constraint')
        ) {
          throw new NotFoundException(`User with ID ${userId} not found`);
        }
        if (
          errorCode === '23505' ||
          errorMessage.includes('unique constraint') ||
          errorMessage.includes('duplicate key') ||
          errorMessage.includes('violates unique constraint') ||
          driverError?.code === '23505' ||
          driverError?.message?.includes('unique constraint') ||
          driverError?.message?.includes('duplicate key')
        ) {
          wallet = await this.walletRepository.findOne({
            where: { userId },
          });
          if (!wallet) {
            throw new NotFoundException(`Wallet not found for user ${userId}`);
          }
        } else {
          throw error;
        }
      }
    }

    return wallet;
  }

  async getBalance(userId: string): Promise<number> {
    const wallet = await this.getWalletByUserId(userId);
    return this.ledgerService.calculateBalance(wallet.id);
  }

  async getWalletById(walletId: string): Promise<Wallet> {
    const wallet = await this.walletRepository.findOne({
      where: { id: walletId },
    });

    if (!wallet) {
      throw new NotFoundException(`Wallet with ID ${walletId} not found`);
    }

    return wallet;
  }
}
