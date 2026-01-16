import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { TransactionService } from './transaction.service';
import { LedgerService } from '../ledger/ledger.service';
import { WalletService } from '../wallet/wallet.service';
import { FundWalletDto } from './dto/fund-wallet.dto';

describe('TransactionService', () => {
  let service: TransactionService;

  const mockQueryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    manager: {
      findOne: jest.fn(),
      save: jest.fn(),
      createQueryBuilder: jest.fn(),
    },
  };

  const mockDataSource = {
    createQueryRunner: jest.fn().mockReturnValue(mockQueryRunner),
  };

  const mockLedgerService = {
    createEntry: jest.fn(),
    calculateBalance: jest.fn(),
    findEntryByTransactionReference: jest.fn(),
    getEntries: jest.fn(),
  };

  const mockWalletService = {
    getWalletByUserId: jest.fn(),
    getWalletById: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionService,
        {
          provide: getDataSourceToken(),
          useValue: mockDataSource,
        },
        {
          provide: LedgerService,
          useValue: mockLedgerService,
        },
        {
          provide: WalletService,
          useValue: mockWalletService,
        },
      ],
    }).compile();

    service = module.get<TransactionService>(TransactionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('fundWallet', () => {
    it('should fund wallet successfully', async () => {
      const fundDto: FundWalletDto = {
        userId: 'user-1',
        amount: 10000,
        externalReference: 'ext-ref-1',
      };

      const wallet = { id: 'wallet-1', userId: 'user-1' };
      const entry = { id: 'entry-1', ...fundDto };

      mockLedgerService.findEntryByTransactionReference.mockResolvedValue(null);
      mockWalletService.getWalletByUserId.mockResolvedValue(wallet);
      mockLedgerService.createEntry.mockResolvedValue(entry);

      const result = await service.fundWallet(fundDto);

      expect(result.success).toBe(true);
      expect(result.transactionReference).toBe('ext-ref-1');
    });

    it('should throw error if external reference already exists', async () => {
      const fundDto: FundWalletDto = {
        userId: 'user-1',
        amount: 10000,
        externalReference: 'ext-ref-1',
      };

      mockLedgerService.findEntryByTransactionReference.mockResolvedValue({
        id: 'entry-1',
      });

      await expect(service.fundWallet(fundDto)).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
