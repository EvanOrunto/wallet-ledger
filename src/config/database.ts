import { Migrator } from '@mikro-orm/migrations';
import { defineConfig, Options } from '@mikro-orm/postgresql';
import { Migration20261225000000_ledger } from '../migrations/Migration20261225000000_ledger';
import { LEDGER_ENTITIES } from '../wallet/infrastructure/ledger.entities';

// A request stuck behind a lock should fail quickly and be retried, not hold a connection.
const LOCK_TIMEOUT_MS = 2_000;
const STATEMENT_TIMEOUT_MS = 5_000;
const ACQUIRE_TIMEOUT_MS = 5_000;

export function databaseOptions(clientUrl: string, poolSize: number): Options {
  return defineConfig({
    clientUrl,
    entities: LEDGER_ENTITIES,
    extensions: [Migrator],
    pool: { min: 0, max: poolSize, acquireTimeoutMillis: ACQUIRE_TIMEOUT_MS },
    driverOptions: {
      connection: { lock_timeout: LOCK_TIMEOUT_MS, statement_timeout: STATEMENT_TIMEOUT_MS },
    },
    migrations: {
      migrationsList: [{ name: Migration20261225000000_ledger.name, class: Migration20261225000000_ledger }],
      snapshot: false,
    },
  });
}
