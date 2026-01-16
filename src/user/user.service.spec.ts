import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken, getDataSourceToken } from '@nestjs/typeorm';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { UserService } from './user.service';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { WalletService } from '../wallet/wallet.service';

describe('UserService', () => {
  let service: UserService;

  const mockRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
  };

  const mockManager = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    getRepository: jest.fn(),
  };

  const mockDataSource = {
    transaction: jest.fn(),
  };

  const mockWalletService = {
    createWallet: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        {
          provide: getRepositoryToken(User),
          useValue: mockRepository,
        },
        {
          provide: getDataSourceToken(),
          useValue: mockDataSource,
        },
        {
          provide: WalletService,
          useValue: mockWalletService,
        },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a user', async () => {
      const createUserDto: CreateUserDto = {
        email: 'test@example.com',
        name: 'Test User',
      };

      const user = {
        id: '1',
        ...createUserDto,
        createdAt: new Date(),
      };

      mockRepository.findOne.mockResolvedValue(null);
      mockManager.create.mockReturnValue(user);
      mockManager.save.mockResolvedValue(user);
      mockWalletService.createWallet.mockResolvedValue({ id: 'wallet-1' });

      mockDataSource.transaction.mockImplementation(
        (callback: (manager: typeof mockManager) => Promise<User>) => {
          return Promise.resolve(callback(mockManager));
        },
      );

      const result = await service.create(createUserDto);

      expect(result).toEqual(user);
      expect(mockDataSource.transaction).toHaveBeenCalled();
      expect(mockManager.create).toHaveBeenCalledWith(User, createUserDto);
      expect(mockManager.save).toHaveBeenCalledWith(User, user);
      expect(mockWalletService.createWallet).toHaveBeenCalledWith(
        '1',
        mockManager,
      );
    });

    it('should throw ConflictException if user exists', async () => {
      const createUserDto: CreateUserDto = {
        email: 'test@example.com',
        name: 'Test User',
      };

      mockRepository.findOne.mockResolvedValue({ id: '1', ...createUserDto });

      await expect(service.create(createUserDto)).rejects.toThrow(
        ConflictException,
      );

      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('findById', () => {
    it('should return a user', async () => {
      const user = {
        id: '1',
        email: 'test@example.com',
        name: 'Test User',
        createdAt: new Date(),
      };

      mockRepository.findOne.mockResolvedValue(user);

      const result = await service.findById('1');

      expect(result).toEqual(user);
    });

    it('should throw NotFoundException if user not found', async () => {
      mockRepository.findOne.mockResolvedValue(null);

      await expect(service.findById('1')).rejects.toThrow(NotFoundException);
    });
  });
});
