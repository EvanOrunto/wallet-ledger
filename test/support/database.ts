import { MikroORM } from '@mikro-orm/postgresql';
import { databaseOptions } from '../../src/config/database';
import { MoveMoneyService } from '../../src/wallet/application/move-money.service';
import { WalletsService } from '../../src/wallet/application/wallets.service';
import { PostgresLedgerAudit } from '../../src/wallet/infrastructure/postgres-ledger.audit';
import { PostgresUnitOfWork } from '../../src/wallet/infrastructure/postgres-unit-of-work';
import { PostgresWalletStore } from '../../src/wallet/infrastructure/postgres-wallet.store';
import { TEST_DATABASE_URL } from './environment';

export async function openLedger() {
  const orm = await MikroORM.init(databaseOptions(TEST_DATABASE_URL, 20));
  await orm.migrator.up();
  return {
    orm,
    money: new MoveMoneyService(new PostgresUnitOfWork(orm.em)),
    wallets: new WalletsService(new PostgresWalletStore(orm.em)),
    audit: new PostgresLedgerAudit(orm.em),
    empty: async () => {
      await orm.em.fork().execute(`truncate entries, transactions, outbox; delete from accounts where kind = 'customer'`);
    },
  };
}

export type Ledger = Awaited<ReturnType<typeof openLedger>>;

export const ngn = (minor: bigint) => ({ minor, currency: 'NGN' });

let keys = 0;
export const newKey = (): string => `test-key-${(keys += 1)}`;

export async function fundedWallet({ wallets, money }: Ledger, ownerId: string, balance: bigint): Promise<string> {
  const { id } = await wallets.open(ownerId, 'NGN');
  if (balance > 0n) {
    await money.deposit({ clientId: 'test', idempotencyKey: newKey(), walletId: id, amount: ngn(balance) });
  }
  return id;
}

export function outcomes<T>(results: readonly PromiseSettledResult<T>[]) {
  return {
    succeeded: results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])),
    failures: results.flatMap((result) => (result.status === 'rejected' ? [(result.reason as { code?: string }).code] : [])),
  };
}
