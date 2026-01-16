import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable, defer } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { IdempotencyService } from '../../idempotency/idempotency.service';
import { Request } from 'express';
import { IdempotencyOptions } from '../decorators/idempotency.decorator';

interface RequestWithIdempotency extends Request {
  idempotencyKey?: string;
  idempotencyRequestHash?: string;
  idempotencyOptions?: IdempotencyOptions;
}

@Injectable()
export class IdempotencyResponseInterceptor implements NestInterceptor {
  constructor(private readonly idempotencyService: IdempotencyService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithIdempotency>();
    const idempotencyKey = request.idempotencyKey;
    const requestHash = request.idempotencyRequestHash;
    const options = request.idempotencyOptions;

    if (!idempotencyKey || !requestHash) {
      return next.handle();
    }

    const ttl = options?.ttl || 86400; // Default 24 hours

    return next.handle().pipe(
      mergeMap((response: unknown) => {
        return defer(async () => {
          await this.idempotencyService.storeKey(
            idempotencyKey,
            requestHash,
            response,
            ttl,
          );
          return response;
        });
      }),
      catchError((error: unknown) => {
        const httpError = error as {
          status?: number;
          statusCode?: number;
          message?: string;
          response?: unknown;
        };
        const errorResponse = {
          error: true,
          statusCode: httpError.status || httpError.statusCode || 500,
          message: httpError.message || 'Internal server error',
          ...(httpError.response &&
          typeof httpError.response === 'object' &&
          httpError.response !== null
            ? httpError.response
            : {}),
        };

        return defer(async () => {
          await this.idempotencyService.markAsFailed(
            idempotencyKey,
            requestHash,
            errorResponse,
            ttl,
          );
          throw error;
        });
      }),
    );
  }
}
