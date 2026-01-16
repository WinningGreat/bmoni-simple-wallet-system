/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, QueryFailedError } from 'typeorm';
import { IdempotencyKey } from './entities/idempotency-key.entity';
import * as crypto from 'crypto';

@Injectable()
export class IdempotencyService {
  constructor(
    @InjectRepository(IdempotencyKey)
    private readonly idempotencyKeyRepository: Repository<IdempotencyKey>,
  ) {}

  generateRequestHash(requestBody: unknown): string {
    const stringified = JSON.stringify(requestBody);
    return crypto.createHash('sha256').update(stringified).digest('hex');
  }

  async checkKey(
    key: string,
    requestHash: string,
  ): Promise<{ exists: boolean; response?: unknown }> {
    const idempotencyKey = await this.idempotencyKeyRepository.findOne({
      where: { key },
    });

    if (!idempotencyKey) {
      return { exists: false };
    }

    if (idempotencyKey.expiresAt < new Date()) {
      await this.idempotencyKeyRepository.remove(idempotencyKey);
      return { exists: false };
    }

    if (idempotencyKey.requestHash !== requestHash) {
      throw new ConflictException(
        'Idempotency key exists but request hash does not match',
      );
    }

    return { exists: true, response: idempotencyKey.response };
  }

  async reserveKey(
    key: string,
    requestHash: string,
    ttlSeconds: number = 86400, // 24 hours default
  ): Promise<{ reserved: true } | { exists: true; response: unknown }> {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + ttlSeconds);

    try {
      await this.idempotencyKeyRepository.insert({
        key,
        requestHash,
        response: null as any,
        status: 'pending',
        expiresAt,
      });
      return { reserved: true };
    } catch (error) {
      const isUniqueViolation =
        error instanceof QueryFailedError &&
        (error as QueryFailedError & { code?: string }).code === '23505';

      if (!isUniqueViolation) {
        throw error;
      }

      const existingKey = await this.idempotencyKeyRepository.findOne({
        where: { key },
      });

      if (!existingKey) {
        throw new ConflictException('Idempotency key conflict');
      }

      if (existingKey.expiresAt < new Date()) {
        await this.idempotencyKeyRepository.remove(existingKey);
        await this.idempotencyKeyRepository.insert({
          key,
          requestHash,
          response: null as any,
          status: 'pending',
          expiresAt,
        });
        return { reserved: true };
      }

      if (existingKey.requestHash !== requestHash) {
        throw new ConflictException(
          'Idempotency key exists but request hash does not match',
        );
      }

      if (existingKey.status === 'pending') {
        throw new ConflictException('Request is still processing');
      }

      if (existingKey.status === 'completed') {
        return { exists: true, response: existingKey.response };
      }

      await this.idempotencyKeyRepository.remove(existingKey);
      await this.idempotencyKeyRepository.insert({
        key,
        requestHash,
        response: null as any,
        status: 'pending',
        expiresAt,
      });
      return { reserved: true };
    }
  }

  async storeKey(
    key: string,
    requestHash: string,
    response: unknown,
    ttlSeconds: number = 86400, // 24 hours default
  ): Promise<void> {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + ttlSeconds);

    const updateResult = await this.idempotencyKeyRepository.update(
      { key },
      {
        status: 'completed',
        response: response as any,
        expiresAt,
      },
    );

    if (updateResult.affected === 0) {
      const idempotencyKey = this.idempotencyKeyRepository.create({
        key,
        requestHash,
        response,
        status: 'completed',
        expiresAt,
      });
      await this.idempotencyKeyRepository.save(idempotencyKey);
    }
  }

  async markAsFailed(
    key: string,
    requestHash: string,
    errorResponse: unknown,
    ttlSeconds: number = 86400, // 24 hours default
  ): Promise<void> {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + ttlSeconds);

    const updateResult = await this.idempotencyKeyRepository.update(
      { key },
      {
        status: 'failed',
        response: errorResponse as any,
        expiresAt,
      },
    );

    if (updateResult.affected === 0) {
      const idempotencyKey = this.idempotencyKeyRepository.create({
        key,
        requestHash,
        response: errorResponse,
        status: 'failed',
        expiresAt,
      });
      await this.idempotencyKeyRepository.save(idempotencyKey);
    }
  }

  async cleanupExpired(): Promise<number> {
    const result = await this.idempotencyKeyRepository.delete({
      expiresAt: LessThan(new Date()),
    });

    return result.affected || 0;
  }
}
