import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { LedgerService } from './ledger.service';
import { LedgerEntry } from './entities/ledger-entry.entity';
import { LedgerDirection } from '../common/types';

describe('LedgerService', () => {
  let service: LedgerService;

  const mockRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    findAndCount: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LedgerService,
        {
          provide: getRepositoryToken(LedgerEntry),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<LedgerService>(LedgerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createEntry', () => {
    it('should create a ledger entry', async () => {
      const entry = {
        id: '1',
        walletId: 'wallet-1',
        amount: 1000,
        direction: LedgerDirection.CREDIT,
        transactionReference: 'ref-1',
        createdAt: new Date(),
      };

      mockRepository.create.mockReturnValue(entry);
      mockRepository.save.mockResolvedValue(entry);

      const result = await service.createEntry(
        'wallet-1',
        1000,
        LedgerDirection.CREDIT,
        'ref-1',
      );

      expect(result).toEqual(entry);
      expect(mockRepository.create).toHaveBeenCalledWith({
        walletId: 'wallet-1',
        amount: 1000,
        direction: LedgerDirection.CREDIT,
        transactionReference: 'ref-1',
      });
    });
  });

  describe('calculateBalance', () => {
    it('should calculate balance correctly', async () => {
      const mockQueryBuilder = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ balance: '5000' }),
      };

      mockRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);

      const result = await service.calculateBalance('wallet-1');

      expect(result).toBe(5000);
    });

    it('should return 0 for empty balance', async () => {
      const mockQueryBuilder = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue(null),
      };

      mockRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);

      const result = await service.calculateBalance('wallet-1');

      expect(result).toBe(0);
    });
  });
});
