import { status } from '@grpc/grpc-js';
import { Logger } from '@nestjs/common';
import { catchError, firstValueFrom, of } from 'rxjs';
import { GrpcExceptionFilter } from '../../src/common/grpc-exception.filter';
import { WalletError } from '../../src/wallet/domain/wallet.errors';

const translate = (error: unknown) =>
  firstValueFrom(new GrpcExceptionFilter().catch(error).pipe(catchError((failure: unknown) => of(failure))));
const withCode = (code: string) => Object.assign(new Error('select secret from accounts'), { code });

describe('GrpcExceptionFilter', () => {
  beforeEach(() => { jest.spyOn(Logger.prototype, 'error').mockImplementation(); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('passes a refusal on to the caller', async () => {
    await expect(translate(new WalletError('WALLET_NOT_FOUND', 'No such wallet'))).resolves.toMatchObject({ code: status.NOT_FOUND, message: 'No such wallet' });
  });

  it.each([
    ['PostgreSQL is down', withCode('ECONNREFUSED')],
    ['the connection drops', new Error('Connection terminated unexpectedly')],
    ['every connection is in use', new Error('Knex: Timeout acquiring a connection')],
    ['a lock takes too long', withCode('55P03')],
  ])('says "try again" when %s', async (_, error) => {
    await expect(translate(error)).resolves.toMatchObject({ code: status.UNAVAILABLE });
  });

  it('hides the details of a bug from the caller', async () => {
    const failure = await translate(withCode('42P01'));
    expect(failure).toEqual({ code: status.INTERNAL, message: 'Something went wrong on our side' });
  });
});
