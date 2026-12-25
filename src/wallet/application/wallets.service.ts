import { Injectable } from '@nestjs/common';
import { CustomerAccount, Entry } from '../domain/ledger';
import { EntryQuery, WalletStore } from './ports';

export interface EntryPage {
  readonly wallet: CustomerAccount;
  readonly entries: readonly Entry[];
  readonly nextOlderThanId: bigint | null;
}

@Injectable()
export class WalletsService {
  constructor(private readonly wallets: WalletStore) {}

  open(ownerId: string, currency: string): Promise<CustomerAccount> {
    return this.wallets.findOrCreate(ownerId, currency);
  }

  get(id: string): Promise<CustomerAccount> {
    return this.wallets.findById(id);
  }

  async listEntries(query: EntryQuery): Promise<EntryPage> {
    const wallet = await this.wallets.findById(query.walletId);
    // One extra row says whether another page exists, without a separate count query.
    const found = await this.wallets.listEntries({ ...query, limit: query.limit + 1 });
    const entries = found.slice(0, query.limit);
    const hasMore = found.length > query.limit;
    return { wallet, entries, nextOlderThanId: hasMore ? (entries.at(-1)?.id ?? null) : null };
  }
}
