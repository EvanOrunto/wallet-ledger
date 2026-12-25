import { EntityManager } from '@mikro-orm/postgresql';
import { Injectable } from '@nestjs/common';
import { LedgerAudit, LedgerFault } from '../application/ports';

const FIND_FAULTS = `
  select 'balance_differs_from_entries' as kind, a.id
  from accounts a left join entries e on e.account_id = a.id
  where a.kind = 'customer'
  group by a.id having a.balance <> coalesce(sum(e.amount), 0)
  union all
  select 'transaction_does_not_balance', t.id
  from transactions t left join entries e on e.transaction_id = t.id
  group by t.id having count(e.id) < 2 or sum(e.amount) <> 0`;

@Injectable()
export class PostgresLedgerAudit extends LedgerAudit {
  constructor(private readonly em: EntityManager) {
    super();
  }

  findFaults(): Promise<readonly LedgerFault[]> {
    return this.em.fork().execute<LedgerFault[]>(FIND_FAULTS);
  }
}
