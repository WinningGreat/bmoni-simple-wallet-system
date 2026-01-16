import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENCY_METADATA_KEY = 'idempotency';

export interface IdempotencyOptions {
  ttl?: number; // TTL in seconds, default: 24 hours
}

export const Idempotency = (options?: IdempotencyOptions) =>
  SetMetadata(IDEMPOTENCY_METADATA_KEY, options || {});
