import { status } from '@grpc/grpc-js';
import { INestMicroservice } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { HealthImplementation } from 'grpc-health-check';
import { AppModule } from '../../src/app.module';
import { grpcOptions } from '../../src/grpc.options';
import { Ledger, newKey, openLedger } from '../support/database';
import { READER_KEY as READER, WRITER_KEY as WRITER } from '../support/environment';
import { walletClient } from '../support/grpc-client';

const URL = '127.0.0.1:50951';

describe('WalletService over gRPC', () => {
  let ledger: Ledger;
  let app: INestMicroservice;
  let client: ReturnType<typeof walletClient>;

  beforeAll(async () => {
    ledger = await openLedger();
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestMicroservice({ ...grpcOptions(URL, new HealthImplementation({ '': 'SERVING' })), logger: false });
    await app.listen();
    client = walletClient(URL);
  });
  afterAll(async () => {
    client.close();
    await app.close();
    await ledger.orm.close(true);
  });
  beforeEach(async () => { await ledger.empty(); });

  const open = async (ownerId: string, currency = 'NGN') =>
    (await client.call('createWallet', { ownerId, currency }, WRITER))['id'] as string;
  const deposit = (walletId: string, amountMinor: string, idempotencyKey = newKey()) =>
    client.call('deposit', { idempotencyKey, walletId, amount: { amountMinor, currency: 'NGN' } }, WRITER);

  it('moves money and shows it in both wallets', async () => {
    const [ada, bayo] = [await open('ada'), await open('bayo')];
    await deposit(ada, '500');
    const amount = { amountMinor: '200', currency: 'NGN' };
    const response = await client.call('transfer', { idempotencyKey: newKey(), fromWalletId: ada, toWalletId: bayo, amount }, WRITER);

    expect(response).toMatchObject({ replayed: false, transaction: { type: 'TRANSACTION_TYPE_TRANSFER', fromWalletId: ada, toWalletId: bayo, amount } });
    await expect(client.call('getWallet', { walletId: ada }, READER)).resolves.toMatchObject({ balance: { amountMinor: '300', currency: 'NGN' } });
    await expect(client.call('listEntries', { walletId: bayo }, READER)).resolves.toMatchObject({
      entries: [{ amount, balanceAfter: amount }],
      nextPageToken: '',
    });
  });

  it('keeps every digit of an amount too large for a JavaScript number', async () => {
    const walletId = await open('ada');
    await deposit(walletId, '9007199254740993');
    await expect(client.call('getWallet', { walletId }, READER)).resolves.toMatchObject({ balance: { amountMinor: '9007199254740993' } });
  });

  it('pages through history without gaps or repeats', async () => {
    const walletId = await open('ada');
    for (const amount of ['1', '2', '3', '4', '5']) await deposit(walletId, amount);

    const seen: string[] = [];
    let pageToken = '';
    do {
      const page = await client.call('listEntries', { walletId, pageSize: 2, pageToken }, READER);
      seen.push(...(page['entries'] as { amount: { amountMinor: string } }[]).map(({ amount }) => amount.amountMinor));
      pageToken = page['nextPageToken'] as string;
    } while (pageToken);
    expect(seen).toEqual(['5', '4', '3', '2', '1']);
  });

  it.each([
    ['no key', undefined, status.UNAUTHENTICATED],
    ['an unknown key', 'guess', status.UNAUTHENTICATED],
    ['a key that may only read', READER, status.PERMISSION_DENIED],
  ])('turns away a write with %s', async (_, key, code) => {
    await expect(client.call('createWallet', { ownerId: 'ada', currency: 'NGN' }, key)).rejects.toMatchObject({ code });
  });

  it.each([
    ['zero', { amountMinor: '0', currency: 'NGN' }],
    ['a negative amount', { amountMinor: '-5', currency: 'NGN' }],
    ['a currency that is not a code', { amountMinor: '5', currency: 'naira' }],
    ['no amount at all', undefined],
  ])('refuses %s', async (_, amount) => {
    const walletId = await open('ada');
    await expect(client.call('deposit', { idempotencyKey: newKey(), walletId, amount }, WRITER)).rejects.toMatchObject({ code: status.INVALID_ARGUMENT });
  });

  it('gives each refusal a status and a code a program can read', async () => {
    const walletId = await open('ada');
    const amount = { amountMinor: '5', currency: 'NGN' };
    const refusal = async (method: string, request: object) => {
      const error = (await client.call(method, request, WRITER).catch((e: unknown) => e)) as { code: status; metadata: { get(key: string): unknown[] } };
      return [error.code, error.metadata.get('error-code')[0]];
    };
    const idempotencyKey = newKey();
    await deposit(walletId, '1', idempotencyKey);

    expect(await refusal('withdraw', { idempotencyKey: newKey(), walletId, amount })).toEqual([status.FAILED_PRECONDITION, 'INSUFFICIENT_FUNDS']);
    expect(await refusal('deposit', { idempotencyKey, walletId, amount })).toEqual([status.ALREADY_EXISTS, 'IDEMPOTENCY_KEY_REUSED']);
    expect(await refusal('getWallet', { walletId: '11111111-1111-4111-8111-111111111111' })).toEqual([status.NOT_FOUND, 'WALLET_NOT_FOUND']);
    expect(await refusal('createWallet', { ownerId: 'ada', currency: 'XXX' })).toEqual([status.INVALID_ARGUMENT, 'UNSUPPORTED_CURRENCY']);
    expect(await refusal('listEntries', { walletId, pageToken: 'made-up' })).toEqual([status.INVALID_ARGUMENT, 'INVALID_REQUEST']);
    expect(await refusal('deposit', { idempotencyKey: newKey(), walletId, amount: { ...amount, currency: 'USD' } })).toEqual([status.INVALID_ARGUMENT, 'CURRENCY_MISMATCH']);
  });

  it('answers busy, without details, when a wallet stays locked', async () => {
    const walletId = await open('ada');
    await ledger.orm.em.fork().transactional(async (em) => {
      await em.execute(`select 1 from accounts where id = '${walletId}' for update`);
      await expect(deposit(walletId, '5')).rejects.toMatchObject({ code: status.UNAVAILABLE, details: expect.not.stringContaining('select') as string });
    });
  });
});
