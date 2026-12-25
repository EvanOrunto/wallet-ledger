import { CustomerAccount, Entry, NewEntry, SettlementAccount, Transaction, TransactionType } from '../domain/ledger';
import { Money } from '../domain/money';

export interface TransactionClaim {
  readonly clientId: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly type: TransactionType;
  readonly amount: Money;
  readonly fromAccountId: string;
  readonly toAccountId: string;
}

export interface ClaimResult {
  readonly isNew: boolean;
  readonly requestHash: string;
  readonly transaction: Transaction;
}

/** What the use cases may do inside one database transaction. */
export interface LedgerSession {
  /** Locks the wallets until the transaction ends. A wallet that does not exist is left out. */
  lockWallets(ids: readonly string[]): Promise<ReadonlyMap<string, CustomerAccount>>;
  /** Throws UNSUPPORTED_CURRENCY if the platform does not hold this currency. */
  settlementAccount(currency: string): Promise<SettlementAccount>;
  /** Takes the idempotency key, or returns the transaction that already holds it. */
  claim(claim: TransactionClaim): Promise<ClaimResult>;
  /** Writes the entries, the new balances and the event that announces them. */
  record(transaction: Transaction, entries: readonly NewEntry[]): Promise<void>;
}

export interface EntryQuery {
  readonly walletId: string;
  readonly limit: number;
  readonly olderThanId?: bigint;
}

/** Injected as abstract classes, because a TypeScript interface does not exist at runtime. */
export abstract class LedgerUnitOfWork {
  /** Runs the work in one transaction. It may run more than once, so it must have no outside effects. */
  abstract run<T>(work: (session: LedgerSession) => Promise<T>): Promise<T>;
}

export abstract class WalletStore {
  abstract findOrCreate(ownerId: string, currency: string): Promise<CustomerAccount>;
  abstract findById(id: string): Promise<CustomerAccount>;
  abstract listEntries(query: EntryQuery): Promise<readonly Entry[]>;
}

export interface LedgerFault {
  readonly kind: 'balance_differs_from_entries' | 'transaction_does_not_balance';
  readonly id: string;
}

export abstract class LedgerAudit {
  abstract findFaults(): Promise<readonly LedgerFault[]>;
}
