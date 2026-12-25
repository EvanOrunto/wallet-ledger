import { Migration } from '@mikro-orm/migrations';

export class Migration20261225000000_ledger extends Migration {
  override up(): void {
    this.addSql(`
      create table accounts (
        id uuid primary key default gen_random_uuid(),
        kind text not null check (kind in ('customer', 'settlement')),
        owner_id text,
        currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
        balance bigint,
        created_at timestamptz not null default now(),
        constraint customer_accounts_have_an_owner_and_a_balance
          check (kind <> 'customer' or (owner_id is not null and balance is not null and balance >= 0)),
        constraint settlement_accounts_have_neither
          check (kind <> 'settlement' or (owner_id is null and balance is null))
      );
      create unique index one_wallet_per_owner_and_currency on accounts (owner_id, currency) where kind = 'customer';
      create unique index one_settlement_account_per_currency on accounts (currency) where kind = 'settlement';
      insert into accounts (kind, currency) values ('settlement', 'NGN'), ('settlement', 'USD'), ('settlement', 'GBP');
    `);

    this.addSql(`
      create table transactions (
        id uuid primary key default gen_random_uuid(),
        client_id text not null,
        idempotency_key text not null,
        request_hash char(64) not null,
        type text not null check (type in ('deposit', 'withdrawal', 'transfer')),
        amount bigint not null check (amount > 0),
        currency char(3) not null,
        from_account_id uuid not null references accounts,
        to_account_id uuid not null references accounts,
        created_at timestamptz not null default now(),
        constraint one_transaction_per_key unique (client_id, idempotency_key),
        check (from_account_id <> to_account_id)
      );
    `);

    this.addSql(`
      create table entries (
        id bigint generated always as identity primary key,
        transaction_id uuid not null references transactions,
        account_id uuid not null references accounts,
        amount bigint not null check (amount <> 0),
        balance_after bigint check (balance_after >= 0),
        created_at timestamptz not null default now()
      );
      create index entries_by_account_newest_first on entries (account_id, id desc);
      create index entries_by_transaction on entries (transaction_id);
    `);

    // The application already guarantees both rules below. The database repeats them so that
    // a script, a console session or a future bug cannot break the books either.
    this.addSql(`
      create function refuse_entry_change() returns trigger language plpgsql as $$
      begin
        raise exception 'entries are append-only: post a new transaction to correct an old one';
      end $$;
      create trigger entries_are_append_only before update or delete on entries
        for each row execute function refuse_entry_change();

      create function check_transaction_balances() returns trigger language plpgsql as $$
      begin
        if (select sum(amount) from entries where transaction_id = new.transaction_id) <> 0 then
          raise exception 'transaction % does not balance', new.transaction_id;
        end if;
        return null;
      end $$;
      create constraint trigger transactions_balance after insert on entries
        deferrable initially deferred for each row execute function check_transaction_balances();
    `);

    this.addSql(`
      create table outbox (
        id bigint generated always as identity primary key,
        event_id uuid not null default gen_random_uuid(),
        type text not null,
        payload jsonb not null,
        created_at timestamptz not null default now(),
        published_at timestamptz
      );
      create index outbox_waiting on outbox (id) where published_at is null;
    `);
  }

  override down(): void {
    this.addSql('drop table outbox, entries, transactions, accounts');
    this.addSql('drop function refuse_entry_change(), check_transaction_balances()');
  }
}
