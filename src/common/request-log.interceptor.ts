import { Metadata } from '@grpc/grpc-js';
import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { clientOf } from './current-client';

/** One line per call: who, what, how long. Never amounts, keys or request bodies. */
@Injectable()
export class RequestLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Request');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const startedAt = performance.now();
    const metadata = context.switchToRpc().getContext<Metadata>();
    const log = (outcome: 'ok' | 'failed'): void => {
      this.logger.log({
        method: context.getHandler().name,
        client: clientOf(metadata),
        requestId: metadata.get('x-request-id')[0],
        outcome,
        durationMs: Math.round(performance.now() - startedAt),
      });
    };
    return next.handle().pipe(tap({ complete: () => { log('ok'); }, error: () => { log('failed'); } }));
  }
}
