import { EntitySchema, Opt } from '@mikro-orm/core';
import { TransactionType } from '../domain/ledger';

/**
 * Table shapes only. The domain never sees these: `ledger.mapper.ts` translates.
 * `Opt` marks what the database fills in.
 */
export interface AccountRow {
  id: Opt<string>;
  kind: 'customer' | 'settlement';
  ownerId: string | null;
  currency: string;
  balance: bigint | null;
  createdAt: Opt<Date>;
}

export interface TransactionRow {
  id: Opt<string>;
  clientId: string;
  idempotencyKey: string;
  requestHash: string;
  type: TransactionType;
  amount: bigint;
  currency: string;
  fromAccountId: string;
  toAccountId: string;
  createdAt: Opt<Date>;
}

export interface EntryRow {
  id: Opt<bigint>;
  transactionId: string;
  accountId: string;
  amount: bigint;
  balanceAfter: bigint | null;
  createdAt: Opt<Date>;
}

export interface OutboxRow {
  id: Opt<bigint>;
  eventId: Opt<string>;
  type: string;
  payload: Record<string, unknown>;
  createdAt: Opt<Date>;
  publishedAt: Date | null;
}

const uuid = { type: 'uuid' } as const;
const text = { type: 'text' } as const;
const amount = { type: 'bigint' } as const;
const createdAt = { type: 'timestamptz', defaultRaw: 'now()' } as const;
const generatedUuid = { type: 'uuid', defaultRaw: 'gen_random_uuid()' } as const;

export const AccountEntity = new EntitySchema<AccountRow>({
  name: 'Account',
  tableName: 'accounts',
  properties: {
    id: { ...generatedUuid, primary: true },
    kind: text,
    ownerId: { ...text, nullable: true },
    currency: text,
    balance: { ...amount, nullable: true },
    createdAt,
  },
});

export const TransactionEntity = new EntitySchema<TransactionRow>({
  name: 'Transaction',
  tableName: 'transactions',
  properties: {
    id: { ...generatedUuid, primary: true },
    clientId: text,
    idempotencyKey: text,
    requestHash: text,
    type: text,
    amount,
    currency: text,
    fromAccountId: uuid,
    toAccountId: uuid,
    createdAt,
  },
});

export const EntryEntity = new EntitySchema<EntryRow>({
  name: 'Entry',
  tableName: 'entries',
  properties: {
    id: { ...amount, primary: true, autoincrement: true },
    transactionId: uuid,
    accountId: uuid,
    amount,
    balanceAfter: { ...amount, nullable: true },
    createdAt,
  },
});

export const OutboxEntity = new EntitySchema<OutboxRow>({
  name: 'Outbox',
  tableName: 'outbox',
  properties: {
    id: { ...amount, primary: true, autoincrement: true },
    eventId: generatedUuid,
    type: text,
    payload: { type: 'json' },
    createdAt,
    publishedAt: { type: 'timestamptz', nullable: true },
  },
});

export const LEDGER_ENTITIES = [AccountEntity, TransactionEntity, EntryEntity, OutboxEntity];
