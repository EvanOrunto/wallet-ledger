import { Transaction } from '../domain/ledger';
import { OutboxRow } from './ledger.entities';

/** The version is part of the name: a breaking change gets a new event, and old consumers keep working. */
export const TRANSACTION_POSTED = 'wallet.transaction.posted.v1';

export function transactionPostedEvent(transaction: Transaction): Pick<OutboxRow, 'type' | 'payload'> {
  return {
    type: TRANSACTION_POSTED,
    payload: {
      transactionId: transaction.id,
      transactionType: transaction.type,
      // A string, because JSON numbers lose precision above 2^53.
      amountMinor: transaction.amount.minor.toString(),
      currency: transaction.amount.currency,
      fromWalletId: transaction.fromWalletId,
      toWalletId: transaction.toWalletId,
      occurredAt: transaction.createdAt.toISOString(),
    },
  };
}
