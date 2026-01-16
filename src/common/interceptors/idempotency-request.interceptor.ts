import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, of } from 'rxjs';
import { IdempotencyService } from '../../idempotency/idempotency.service';
import { Request } from 'express';
import {
  IDEMPOTENCY_METADATA_KEY,
  IdempotencyOptions,
} from '../decorators/idempotency.decorator';

@Injectable()
export class IdempotencyRequestInterceptor implements NestInterceptor {
  constructor(
    private readonly idempotencyService: IdempotencyService,
    private readonly reflector: Reflector,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const request = context.switchToHttp().getRequest<Request>();
    const handler = context.getHandler();

    const idempotencyOptions = this.reflector.get<
      IdempotencyOptions | undefined
    >(IDEMPOTENCY_METADATA_KEY, handler);

    if (!idempotencyOptions) {
      return next.handle();
    }

    const idempotencyKey = request.headers['idempotency-key'] as
      | string
      | undefined;

    if (!idempotencyKey) {
      throw new BadRequestException('Idempotency-Key header is required');
    }

    const requestBody: unknown = request.body;
    const requestHash =
      this.idempotencyService.generateRequestHash(requestBody);

    const reserveResult = await this.idempotencyService.reserveKey(
      idempotencyKey,
      requestHash,
      idempotencyOptions?.ttl || 86400,
    );

    if ('exists' in reserveResult && reserveResult.exists) {
      const cachedResponse = reserveResult.response as {
        error?: boolean;
        statusCode?: number;
        message?: string;
      };

      if (cachedResponse?.error === true) {
        const statusCode =
          cachedResponse.statusCode || HttpStatus.INTERNAL_SERVER_ERROR;
        throw new HttpException(cachedResponse, statusCode);
      }

      return of(reserveResult.response);
    }

    const requestWithIdempotency = request as Request & {
      idempotencyKey?: string;
      idempotencyRequestHash?: string;
      idempotencyOptions?: IdempotencyOptions;
    };
    requestWithIdempotency.idempotencyKey = idempotencyKey;
    requestWithIdempotency.idempotencyRequestHash = requestHash;
    requestWithIdempotency.idempotencyOptions = idempotencyOptions;

    return next.handle();
  }
}
