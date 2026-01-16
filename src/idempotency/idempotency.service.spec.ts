import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { ConflictException } from '@nestjs/common';
import { IdempotencyService } from './idempotency.service';
import { IdempotencyKey } from './entities/idempotency-key.entity';

describe('IdempotencyService', () => {
  let service: IdempotencyService;

  const mockRepository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
    delete: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IdempotencyService,
        {
          provide: getRepositoryToken(IdempotencyKey),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<IdempotencyService>(IdempotencyService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('checkKey', () => {
    it('should return exists: false if key not found', async () => {
      mockRepository.findOne.mockResolvedValue(null);

      const result = await service.checkKey('key-1', 'hash-1');

      expect(result).toEqual({ exists: false });
    });

    it('should return cached response if key exists and not expired', async () => {
      const idempotencyKey = {
        key: 'key-1',
        requestHash: 'hash-1',
        response: { data: 'cached' },
        expiresAt: new Date(Date.now() + 3600000), // 1 hour from now
      };

      mockRepository.findOne.mockResolvedValue(idempotencyKey);

      const result = await service.checkKey('key-1', 'hash-1');

      expect(result).toEqual({
        exists: true,
        response: { data: 'cached' },
      });
    });
  });

  describe('reserveKey', () => {
    it('should successfully reserve a new key', async () => {
      mockRepository.insert.mockResolvedValue({
        identifiers: [{ key: 'key-1' }],
        generatedMaps: [],
        raw: [],
      });

      const result = await service.reserveKey('key-1', 'hash-1', 3600);

      expect(result).toEqual({ reserved: true });
      expect(mockRepository.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          key: 'key-1',
          requestHash: 'hash-1',
          response: null,
          status: 'pending',
        }),
      );
    });

    it('should return cached response if key exists with completed status', async () => {
      const existingKey = {
        key: 'key-1',
        requestHash: 'hash-1',
        response: { data: 'cached' },
        status: 'completed',
        expiresAt: new Date(Date.now() + 3600000),
      };

      const uniqueError = Object.assign(
        new QueryFailedError('query', [], new Error()),
        {
          code: '23505',
        },
      );
      mockRepository.insert.mockRejectedValueOnce(uniqueError);

      mockRepository.findOne.mockResolvedValue(existingKey);

      const result = await service.reserveKey('key-1', 'hash-1', 3600);

      expect(result).toEqual({
        exists: true,
        response: { data: 'cached' },
      });
    });

    it('should throw ConflictException if key exists with pending status', async () => {
      const existingKey = {
        key: 'key-1',
        requestHash: 'hash-1',
        response: null,
        status: 'pending',
        expiresAt: new Date(Date.now() + 3600000),
      };

      const uniqueError = Object.assign(
        new QueryFailedError('query', [], new Error()),
        {
          code: '23505',
        },
      );
      mockRepository.insert.mockRejectedValueOnce(uniqueError);
      mockRepository.findOne.mockResolvedValue(existingKey);

      await expect(service.reserveKey('key-1', 'hash-1', 3600)).rejects.toThrow(
        new ConflictException('Request is still processing'),
      );

      expect(mockRepository.findOne).toHaveBeenCalledWith({
        where: { key: 'key-1' },
      });
    });

    it('should throw ConflictException if hash does not match', async () => {
      const existingKey = {
        key: 'key-1',
        requestHash: 'hash-1',
        response: { data: 'cached' },
        status: 'completed',
        expiresAt: new Date(Date.now() + 3600000),
      };

      const uniqueError = Object.assign(
        new QueryFailedError('query', [], new Error()),
        {
          code: '23505',
        },
      );
      mockRepository.insert.mockRejectedValueOnce(uniqueError);
      mockRepository.findOne.mockResolvedValue(existingKey);

      await expect(service.reserveKey('key-1', 'hash-2', 3600)).rejects.toThrow(
        new ConflictException(
          'Idempotency key exists but request hash does not match',
        ),
      );

      expect(mockRepository.findOne).toHaveBeenCalledWith({
        where: { key: 'key-1' },
      });
    });
  });

  describe('storeKey', () => {
    it('should update existing pending record to completed', async () => {
      mockRepository.update.mockResolvedValue({
        affected: 1,
        generatedMaps: [],
        raw: [],
      });

      await service.storeKey('key-1', 'hash-1', { data: 'response' }, 3600);

      expect(mockRepository.update).toHaveBeenCalledWith(
        { key: 'key-1' },
        expect.objectContaining({
          status: 'completed',
          response: { data: 'response' },
        }),
      );
    });

    it('should create new record if none exists', async () => {
      const key = {
        key: 'key-1',
        requestHash: 'hash-1',
        response: { data: 'response' },
        status: 'completed',
        expiresAt: new Date(),
      };

      mockRepository.update.mockResolvedValue({
        affected: 0,
        generatedMaps: [],
        raw: [],
      });
      mockRepository.create.mockReturnValue(key);
      mockRepository.save.mockResolvedValue(key);

      await service.storeKey('key-1', 'hash-1', { data: 'response' }, 3600);

      expect(mockRepository.update).toHaveBeenCalled();
      expect(mockRepository.create).toHaveBeenCalled();
      expect(mockRepository.save).toHaveBeenCalled();
    });
  });

  describe('markAsFailed', () => {
    it('should update existing pending record to failed', async () => {
      const errorResponse = {
        error: true,
        statusCode: 500,
        message: 'Internal server error',
      };

      mockRepository.update.mockResolvedValue({
        affected: 1,
        generatedMaps: [],
        raw: [],
      });

      await service.markAsFailed('key-1', 'hash-1', errorResponse, 3600);

      expect(mockRepository.update).toHaveBeenCalledWith(
        { key: 'key-1' },
        expect.objectContaining({
          status: 'failed',
          response: errorResponse,
        }),
      );
    });

    it('should create new record if none exists', async () => {
      const errorResponse = {
        error: true,
        statusCode: 500,
        message: 'Internal server error',
      };

      const key = {
        key: 'key-1',
        requestHash: 'hash-1',
        response: errorResponse,
        status: 'failed',
        expiresAt: new Date(),
      };

      mockRepository.update.mockResolvedValue({
        affected: 0,
        generatedMaps: [],
        raw: [],
      });
      mockRepository.create.mockReturnValue(key);
      mockRepository.save.mockResolvedValue(key);

      await service.markAsFailed('key-1', 'hash-1', errorResponse, 3600);

      expect(mockRepository.update).toHaveBeenCalled();
      expect(mockRepository.create).toHaveBeenCalled();
      expect(mockRepository.save).toHaveBeenCalled();
    });
  });
});
