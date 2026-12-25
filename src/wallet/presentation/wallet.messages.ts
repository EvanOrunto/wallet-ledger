import { EntryPage } from '../application/wallets.service';
import { MoveResult } from '../application/move-money.service';
import { CustomerAccount, Entry, Transaction, TransactionType } from '../domain/ledger';
import { Money, positiveMoney } from '../domain/money';
import { WalletError } from '../domain/wallet.errors';
import { MoneyDto } from './wallet.dto';

interface TimestampMessage {
  readonly seconds: number;
  readonly nanos: number;
}
interface MoneyMessage {
  readonly amountMinor: string;
  readonly currency: string;
}
export interface WalletMessage {
  readonly id: string;
  readonly ownerId: string;
  readonly balance: MoneyMessage;
  readonly createdAt: TimestampMessage;
}
interface TransactionMessage {
  readonly id: string;
  readonly type: string;
  readonly amount: MoneyMessage;
  readonly fromWalletId: string;
  readonly toWalletId: string;
  readonly createdAt: TimestampMessage;
}
export interface PostTransactionMessage {
  readonly transaction: TransactionMessage;
  readonly replayed: boolean;
}
interface EntryMessage {
  readonly id: string;
  readonly transactionId: string;
  readonly amount: MoneyMessage;
  readonly balanceAfter: MoneyMessage;
  readonly createdAt: TimestampMessage;
}
export interface ListEntriesMessage {
  readonly entries: readonly EntryMessage[];
  readonly nextPageToken: string;
}

const TYPE_NAMES: Readonly<Record<TransactionType, string>> = {
  deposit: 'TRANSACTION_TYPE_DEPOSIT',
  withdrawal: 'TRANSACTION_TYPE_WITHDRAWAL',
  transfer: 'TRANSACTION_TYPE_TRANSFER',
};

export function toMoney({ amountMinor, currency }: MoneyDto): Money {
  return positiveMoney(BigInt(amountMinor), currency);
}

export function walletMessage(wallet: CustomerAccount): WalletMessage {
  return {
    id: wallet.id,
    ownerId: wallet.ownerId,
    balance: money(wallet.balance, wallet.currency),
    createdAt: timestamp(wallet.createdAt),
  };
}

export function postTransactionMessage({ transaction, replayed }: MoveResult): PostTransactionMessage {
  return { transaction: transactionMessage(transaction), replayed };
}

export function listEntriesMessage({ wallet, entries, nextOlderThanId }: EntryPage): ListEntriesMessage {
  return {
    entries: entries.map((entry) => entryMessage(entry, wallet.currency)),
    nextPageToken: nextOlderThanId === null ? '' : encodePageToken(nextOlderThanId),
  };
}

/** Opaque on purpose: callers must not build tokens themselves, so the paging key can change later. */
export function encodePageToken(olderThanId: bigint): string {
  return Buffer.from(olderThanId.toString()).toString('base64url');
}

export function decodePageToken(token: string): bigint {
  const text = Buffer.from(token, 'base64url').toString();
  if (!/^[1-9]\d{0,17}$/.test(text)) {
    throw new WalletError('INVALID_REQUEST', 'page_token is not one this service issued');
  }
  return BigInt(text);
}

function transactionMessage(transaction: Transaction): TransactionMessage {
  return {
    id: transaction.id,
    type: TYPE_NAMES[transaction.type],
    amount: money(transaction.amount.minor, transaction.amount.currency),
    fromWalletId: transaction.fromWalletId ?? '',
    toWalletId: transaction.toWalletId ?? '',
    createdAt: timestamp(transaction.createdAt),
  };
}

function entryMessage(entry: Entry, currency: string): EntryMessage {
  return {
    id: entry.id.toString(),
    transactionId: entry.transactionId,
    amount: money(entry.amount, currency),
    balanceAfter: money(entry.balanceAfter ?? 0n, currency),
    createdAt: timestamp(entry.createdAt),
  };
}

function money(minor: bigint, currency: string): MoneyMessage {
  return { amountMinor: minor.toString(), currency };
}

function timestamp(date: Date): TimestampMessage {
  const milliseconds = date.getTime();
  return { seconds: Math.floor(milliseconds / 1_000), nanos: (milliseconds % 1_000) * 1_000_000 };
}
