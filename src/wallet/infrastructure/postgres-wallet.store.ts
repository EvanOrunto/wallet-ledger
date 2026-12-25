import { EntityManager } from '@mikro-orm/postgresql';
import { Injectable } from '@nestjs/common';
import { EntryQuery, WalletStore } from '../application/ports';
import { CustomerAccount, Entry } from '../domain/ledger';
import { WalletError } from '../domain/wallet.errors';
import { AccountEntity, EntryEntity } from './ledger.entities';
import { toCustomerAccount, toEntry } from './ledger.mapper';

// Creates nothing when the currency has no settlement account to balance it against.
const CREATE_WALLET = `
  insert into accounts (kind, owner_id, currency, balance)
  select 'customer', ?, currency, 0 from accounts where kind = 'settlement' and currency = ?
  on conflict (owner_id, currency) where kind = 'customer' do nothing`;

@Injectable()
export class PostgresWalletStore extends WalletStore {
  constructor(private readonly em: EntityManager) {
    super();
  }

  async findOrCreate(ownerId: string, currency: string): Promise<CustomerAccount> {
    const em = this.em.fork();
    await em.execute(CREATE_WALLET, [ownerId, currency]);
    const row = await em.findOne(AccountEntity, { kind: 'customer', ownerId, currency });
    if (!row) {
      throw new WalletError('UNSUPPORTED_CURRENCY', `${currency} is not supported`);
    }
    return toCustomerAccount(row);
  }

  async findById(id: string): Promise<CustomerAccount> {
    const row = await this.em.fork().findOne(AccountEntity, { id, kind: 'customer' });
    if (!row) {
      throw new WalletError('WALLET_NOT_FOUND', `Wallet ${id} does not exist`);
    }
    return toCustomerAccount(row);
  }

  async listEntries({ walletId, limit, olderThanId }: EntryQuery): Promise<readonly Entry[]> {
    const rows = await this.em.fork().find(
      EntryEntity,
      { accountId: walletId, ...(olderThanId === undefined ? {} : { id: { $lt: olderThanId } }) },
      { orderBy: { id: 'desc' }, limit },
    );
    return rows.map(toEntry);
  }
}
