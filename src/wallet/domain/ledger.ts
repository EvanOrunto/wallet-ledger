import { MAX_MINOR_UNITS, Money } from './money';
import { WalletError } from './wallet.errors';

export type TransactionType = 'deposit' | 'withdrawal' | 'transfer';

export interface CustomerAccount {
  readonly kind: 'customer';
  readonly id: string;
  readonly ownerId: string;
  readonly currency: string;
  readonly balance: bigint;
  readonly createdAt: Date;
}

/** Stands for the world outside the platform. Its balance is derived from entries, never stored. */
export interface SettlementAccount {
  readonly kind: 'settlement';
  readonly id: string;
  readonly currency: string;
}

export type Account = CustomerAccount | SettlementAccount;

export interface NewEntry {
  readonly accountId: string;
  readonly amount: bigint;
  /** Null for settlement accounts, which hold no stored balance. */
  readonly balanceAfter: bigint | null;
}

export interface Entry extends NewEntry {
  readonly id: bigint;
  readonly transactionId: string;
  readonly createdAt: Date;
}

export interface Transaction {
  readonly id: string;
  readonly type: TransactionType;
  readonly amount: Money;
  /** Null when the money came from outside the platform. */
  readonly fromWalletId: string | null;
  /** Null when the money left the platform. */
  readonly toWalletId: string | null;
  readonly createdAt: Date;
}

/** Turns one movement into two entries that cancel out, or refuses it. */
export function postMovement(from: Account, to: Account, amount: Money): readonly [NewEntry, NewEntry] {
  if (from.id === to.id) {
    throw new WalletError('SAME_WALLET', 'Money cannot be moved from a wallet to itself');
  }
  if (from.currency !== amount.currency || to.currency !== amount.currency) {
    throw new WalletError('CURRENCY_MISMATCH', `Every wallet in this movement must hold ${amount.currency}`);
  }
  return [enter(from, -amount.minor), enter(to, amount.minor)];
}

function enter(account: Account, amount: bigint): NewEntry {
  if (account.kind === 'settlement') {
    return { accountId: account.id, amount, balanceAfter: null };
  }
  const balanceAfter = account.balance + amount;
  if (balanceAfter < 0n) {
    throw new WalletError('INSUFFICIENT_FUNDS', 'The wallet balance is too low for this movement');
  }
  if (balanceAfter > MAX_MINOR_UNITS) {
    throw new WalletError('BALANCE_LIMIT_EXCEEDED', 'The wallet cannot hold this much money');
  }
  return { accountId: account.id, amount, balanceAfter };
}
