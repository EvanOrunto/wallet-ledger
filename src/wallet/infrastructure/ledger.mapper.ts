import { CustomerAccount, Entry, SettlementAccount, Transaction } from '../domain/ledger';
import { AccountRow, EntryRow, TransactionRow } from './ledger.entities';

export function toCustomerAccount(row: AccountRow): CustomerAccount {
  if (row.ownerId === null || row.balance === null) {
    throw new Error(`Account ${row.id} is not a customer wallet`);
  }
  return {
    kind: 'customer',
    id: row.id,
    ownerId: row.ownerId,
    currency: row.currency,
    balance: row.balance,
    createdAt: row.createdAt,
  };
}

export function toSettlementAccount(row: AccountRow): SettlementAccount {
  return { kind: 'settlement', id: row.id, currency: row.currency };
}

export function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    type: row.type,
    amount: { minor: row.amount, currency: row.currency },
    fromWalletId: row.type === 'deposit' ? null : row.fromAccountId,
    toWalletId: row.type === 'withdrawal' ? null : row.toAccountId,
    createdAt: row.createdAt,
  };
}

export function toEntry(row: EntryRow): Entry {
  return {
    id: row.id,
    transactionId: row.transactionId,
    accountId: row.accountId,
    amount: row.amount,
    balanceAfter: row.balanceAfter,
    createdAt: row.createdAt,
  };
}
