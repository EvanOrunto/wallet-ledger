import { LockMode } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { ClaimResult, LedgerSession, TransactionClaim } from '../application/ports';
import { CustomerAccount, NewEntry, SettlementAccount, Transaction } from '../domain/ledger';
import { WalletError } from '../domain/wallet.errors';
import { AccountEntity, EntryEntity, EntryRow, OutboxEntity, OutboxRow, TransactionEntity } from './ledger.entities';
import { toCustomerAccount, toSettlementAccount, toTransaction } from './ledger.mapper';
import { transactionPostedEvent } from './transaction-posted.event';

const CLAIM_KEY = `
  insert into transactions
    (client_id, idempotency_key, request_hash, type, amount, currency, from_account_id, to_account_id)
  values (?, ?, ?, ?, ?, ?, ?, ?)
  on conflict (client_id, idempotency_key) do nothing
  returning id`;

export class PostgresLedgerSession implements LedgerSession {
  constructor(private readonly em: EntityManager) {}

  async lockWallets(ids: readonly string[]): Promise<ReadonlyMap<string, CustomerAccount>> {
    // Always locking in id order means two opposite transfers queue up instead of deadlocking.
    const rows = await this.em.find(
      AccountEntity,
      { id: { $in: [...ids] }, kind: 'customer' },
      { lockMode: LockMode.PESSIMISTIC_WRITE, orderBy: { id: 'asc' } },
    );
    return new Map(rows.map((row) => [row.id, toCustomerAccount(row)]));
  }

  async settlementAccount(currency: string): Promise<SettlementAccount> {
    const row = await this.em.findOne(AccountEntity, { kind: 'settlement', currency });
    if (!row) {
      throw new WalletError('UNSUPPORTED_CURRENCY', `${currency} is not supported`);
    }
    return toSettlementAccount(row);
  }

  async claim(claim: TransactionClaim): Promise<ClaimResult> {
    // If another request holds the same key and has not finished, PostgreSQL waits here for it.
    const inserted = await this.em.execute<{ id: string }[]>(CLAIM_KEY, [
      claim.clientId,
      claim.idempotencyKey,
      claim.requestHash,
      claim.type,
      claim.amount.minor.toString(),
      claim.amount.currency,
      claim.fromAccountId,
      claim.toAccountId,
    ]);
    const row = await this.em.findOneOrFail(TransactionEntity, {
      clientId: claim.clientId,
      idempotencyKey: claim.idempotencyKey,
    });
    return { isNew: inserted.length === 1, requestHash: row.requestHash, transaction: toTransaction(row) };
  }

  async record(transaction: Transaction, entries: readonly NewEntry[]): Promise<void> {
    await this.em.insertMany<EntryRow>(
      EntryEntity,
      entries.map((entry) => ({ ...entry, transactionId: transaction.id })),
    );
    for (const { accountId, balanceAfter } of entries) {
      if (balanceAfter !== null) {
        await this.em.nativeUpdate(AccountEntity, { id: accountId }, { balance: balanceAfter });
      }
    }
    await this.em.insert<OutboxRow>(OutboxEntity, transactionPostedEvent(transaction));
  }
}
