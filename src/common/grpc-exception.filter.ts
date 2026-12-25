import { Metadata, status } from '@grpc/grpc-js';
import { Catch, ExceptionFilter, Logger } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { Observable, throwError } from 'rxjs';
import { WalletError, WalletErrorCode } from '../wallet/domain/wallet.errors';

interface GrpcFailure {
  readonly code: status;
  readonly message: string;
  readonly metadata?: Metadata;
}

const STATUS_BY_CODE: Readonly<Record<WalletErrorCode, status>> = {
  INVALID_REQUEST: status.INVALID_ARGUMENT,
  UNSUPPORTED_CURRENCY: status.INVALID_ARGUMENT,
  CURRENCY_MISMATCH: status.INVALID_ARGUMENT,
  SAME_WALLET: status.INVALID_ARGUMENT,
  WALLET_NOT_FOUND: status.NOT_FOUND,
  INSUFFICIENT_FUNDS: status.FAILED_PRECONDITION,
  BALANCE_LIMIT_EXCEEDED: status.FAILED_PRECONDITION,
  IDEMPOTENCY_KEY_REUSED: status.ALREADY_EXISTS,
};

const TEMPORARY_CODES: ReadonlySet<string> = new Set([
  '55P03', // lock timeout
  '57014', // statement timeout
  '40P01', // deadlock
  '40001', // serialization failure
  '53300', // too many connections
  '57P01', // shutting down
  '57P03', // starting up
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
]);
// The driver and the pool report these two without a code.
const LOST_CONNECTION = /Connection terminated|Timeout acquiring a connection/;

/** The one place where failures become gRPC statuses. Anything unexpected is logged here and hidden from the caller. */
@Catch()
export class GrpcExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GrpcExceptionFilter.name);

  catch(error: unknown): Observable<never> {
    const failure = this.translate(error);
    return throwError(() => failure);
  }

  private translate(error: unknown): GrpcFailure {
    if (error instanceof WalletError) {
      const metadata = new Metadata();
      metadata.set('error-code', error.code);
      return { code: STATUS_BY_CODE[error.code], message: error.message, metadata };
    }
    if (error instanceof RpcException) {
      return error.getError() as GrpcFailure;
    }
    this.logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    return isTemporary(error)
      ? { code: status.UNAVAILABLE, message: 'The service is busy. Retry with the same idempotency key' }
      : { code: status.INTERNAL, message: 'Something went wrong on our side' };
  }
}

function isTemporary(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = 'code' in error ? String(error.code) : '';
  return TEMPORARY_CODES.has(code) || LOST_CONNECTION.test(error.message);
}
