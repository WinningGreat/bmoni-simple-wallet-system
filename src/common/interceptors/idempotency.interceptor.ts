import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { IdempotencyService } from '../../idempotency/idempotency.service';
import { Request } from 'express';

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly idempotencyService: IdempotencyService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const idempotencyKey = request.headers['idempotency-key'] as
      | string
      | undefined;

    if (!idempotencyKey) {
      return next.handle();
    }

    const requestBody: unknown = request.body;
    const requestHash =
      this.idempotencyService.generateRequestHash(requestBody);

    return new Observable((observer) => {
      void this.idempotencyService
        .checkKey(idempotencyKey, requestHash)
        .then((result) => {
          if (result.exists) {
            observer.next(result.response);
            observer.complete();
          } else {
            next
              .handle()
              .pipe(
                tap((response) => {
                  void this.idempotencyService.storeKey(
                    idempotencyKey,
                    requestHash,
                    response,
                  );
                }),
              )
              .subscribe({
                next: (value) => observer.next(value),
                error: (err) => observer.error(err),
                complete: () => observer.complete(),
              });
          }
        })
        .catch((err) => observer.error(err));
    });
  }
}
