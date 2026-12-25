import { PostgresLedgerAudit } from '../wallet/infrastructure/postgres-ledger.audit';
import { withDatabase } from './with-database';

/** Checks every balance against its entries. Exits with 1 if the books do not add up, so a scheduler can alert. */
void withDatabase(async (orm) => {
  const faults = await new PostgresLedgerAudit(orm.em).findFaults();
  console.log(JSON.stringify({ ok: faults.length === 0, faults }));
  return faults.length === 0 ? 0 : 1;
});
