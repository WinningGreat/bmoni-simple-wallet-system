import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WalletService } from './wallet.service';
import { Wallet } from './entities/wallet.entity';
import { UserService } from '../user/user.service';
import { LedgerService } from '../ledger/ledger.service';

describe('WalletService', () => {
  let service: WalletService;

  const mockRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
  };

  const mockUserService = {
    findById: jest.fn(),
  };

  const mockLedgerService = {
    calculateBalance: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WalletService,
        {
          provide: getRepositoryToken(Wallet),
          useValue: mockRepository,
        },
        {
          provide: UserService,
          useValue: mockUserService,
        },
        {
          provide: LedgerService,
          useValue: mockLedgerService,
        },
      ],
    }).compile();

    service = module.get<WalletService>(WalletService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getBalance', () => {
    it('should return balance', async () => {
      const wallet = {
        id: 'wallet-1',
        userId: 'user-1',
        createdAt: new Date(),
      };

      mockRepository.findOne.mockResolvedValue(wallet);
      mockLedgerService.calculateBalance.mockResolvedValue(5000);

      const result = await service.getBalance('user-1');

      expect(result).toBe(5000);
      expect(mockLedgerService.calculateBalance).toHaveBeenCalledWith(
        'wallet-1',
      );
    });
  });
});
