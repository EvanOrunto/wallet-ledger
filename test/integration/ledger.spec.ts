import { fundedWallet, Ledger, newKey, ngn, openLedger, outcomes } from '../support/database';

describe('the ledger on PostgreSQL', () => {
  let ledger: Ledger;

  beforeAll(async () => { ledger = await openLedger(); });
  afterAll(async () => { await ledger.orm.close(true); });
  beforeEach(async () => { await ledger.empty(); });
  // Whatever a test did, the books must still add up.
  afterEach(async () => { expect(await ledger.audit.findFaults()).toEqual([]); });

  const balanceOf = async (id: string) => (await ledger.wallets.get(id)).balance;
  const sql = <T>(query: string) => ledger.orm.em.fork().execute<T[]>(query);

  describe('when requests overlap', () => {
    it('lets exactly 10 of 50 withdrawals through when there is money for 10', async () => {
      const walletId = await fundedWallet(ledger, 'ada', 1_000n);
      const { succeeded, failures } = outcomes(
        await Promise.allSettled(
          Array.from({ length: 50 }, () =>
            ledger.money.withdraw({ clientId: 'test', idempotencyKey: newKey(), walletId, amount: ngn(100n) }),
          ),
        ),
      );
      expect(succeeded).toHaveLength(10);
      expect(failures).toEqual(Array(40).fill('INSUFFICIENT_FUNDS'));
      expect(await balanceOf(walletId)).toBe(0n);
    });

    it('moves money once when the same request arrives 30 times at once', async () => {
      const from = await fundedWallet(ledger, 'ada', 1_000n);
      const to = await fundedWallet(ledger, 'bayo', 0n);
      const request = { clientId: 'test', idempotencyKey: newKey(), fromWalletId: from, toWalletId: to, amount: ngn(100n) };

      const results = await Promise.all(Array.from({ length: 30 }, () => ledger.money.transfer(request)));

      expect(results.filter(({ replayed }) => !replayed)).toHaveLength(1);
      expect(new Set(results.map(({ transaction }) => transaction.id)).size).toBe(1);
      expect([await balanceOf(from), await balanceOf(to)]).toEqual([900n, 100n]);
    });

    it('does not deadlock when two wallets pay each other', async () => {
      const [a, b] = [await fundedWallet(ledger, 'ada', 5_000n), await fundedWallet(ledger, 'bayo', 5_000n)];
      const deadlocks = async () => (await sql<{ deadlocks: string }>('select deadlocks from pg_stat_database where datname = current_database()'))[0]?.deadlocks;
      const before = await deadlocks();
      await Promise.all(
        Array.from({ length: 60 }, (_, i) =>
          ledger.money.transfer({
            clientId: 'test', idempotencyKey: newKey(), amount: ngn(10n),
            fromWalletId: i % 2 ? a : b, toWalletId: i % 2 ? b : a,
          }),
        ),
      );
      expect(await deadlocks()).toBe(before);
      expect([await balanceOf(a), await balanceOf(b)]).toEqual([5_000n, 5_000n]);
    });

    it('opens one wallet when the same owner asks 20 times at once', async () => {
      const opened = await Promise.all(Array.from({ length: 20 }, () => ledger.wallets.open('ada', 'NGN')));
      expect(new Set(opened.map(({ id }) => id)).size).toBe(1);
    });

    it('neither creates nor loses money over 400 random movements', async () => {
      const ids = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((owner) => fundedWallet(ledger, owner, 10_000n)));
      const pick = () => ids[Math.floor(Math.random() * ids.length)] ?? '';
      const { failures } = outcomes(
        await Promise.allSettled(
          Array.from({ length: 400 }, () =>
            ledger.money.transfer({
              clientId: 'test', idempotencyKey: newKey(), fromWalletId: pick(), toWalletId: pick(),
              amount: ngn(BigInt(1 + Math.floor(Math.random() * 6_000))),
            }),
          ),
        ),
      );
      expect(failures.filter((code) => code !== 'INSUFFICIENT_FUNDS' && code !== 'SAME_WALLET')).toEqual([]);
      const balances = await Promise.all(ids.map(balanceOf));
      expect(balances.reduce((total, balance) => total + balance, 0n)).toBe(50_000n);
    });
  });

  describe('idempotency keys', () => {
    it('belong to one client, so two clients can use the same one', async () => {
      const walletId = await fundedWallet(ledger, 'ada', 0n);
      const request = { idempotencyKey: 'order-0001', walletId, amount: ngn(100n) };
      await ledger.money.deposit({ ...request, clientId: 'shop' });
      await ledger.money.deposit({ ...request, clientId: 'bank' });
      expect(await balanceOf(walletId)).toBe(200n);
    });

    it('stay free after a refusal, so the same request can succeed once there is money', async () => {
      const walletId = await fundedWallet(ledger, 'ada', 0n);
      const request = { clientId: 'test', idempotencyKey: newKey(), walletId, amount: ngn(100n) };
      await expect(ledger.money.withdraw(request)).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
      await ledger.money.deposit({ ...request, idempotencyKey: newKey() });
      await expect(ledger.money.withdraw(request)).resolves.toMatchObject({ replayed: false });
    });

    it('return the original transaction even after the money is gone', async () => {
      const walletId = await fundedWallet(ledger, 'ada', 100n);
      const request = { clientId: 'test', idempotencyKey: newKey(), walletId, amount: ngn(100n) };
      const first = await ledger.money.withdraw(request);
      await expect(ledger.money.withdraw(request)).resolves.toEqual({ ...first, replayed: true });
    });
  });

  describe('the database as the last line of defence', () => {
    const transaction = `insert into transactions (client_id, idempotency_key, request_hash, type, amount, currency, from_account_id, to_account_id)
      select 'console', gen_random_uuid(), repeat('0', 64), 'transfer', 5, 'NGN', a.id, b.id
      from accounts a, accounts b where a.owner_id = 'ada' and b.owner_id = 'bayo' returning id`;

    beforeEach(async () => {
      await fundedWallet(ledger, 'ada', 100n);
      await fundedWallet(ledger, 'bayo', 0n);
    });

    it('refuses a transaction with only one side', async () => {
      await expect(
        sql(`with t as (${transaction}) insert into entries (transaction_id, account_id, amount)
             select t.id, a.id, 5 from t, accounts a where a.owner_id = 'bayo'`),
      ).rejects.toThrow('does not balance');
    });

    it('refuses to rewrite history', async () => {
      await expect(sql('update entries set amount = amount * 2')).rejects.toThrow('append-only');
      await expect(sql('delete from entries')).rejects.toThrow('append-only');
    });

    it('refuses a negative balance', async () => {
      await expect(sql(`update accounts set balance = -1 where owner_id = 'ada'`)).rejects.toThrow('customer_accounts_have_an_owner_and_a_balance');
    });
  });

  it('finds a balance that was changed by hand', async () => {
    const walletId = await fundedWallet(ledger, 'ada', 100n);
    await sql(`update accounts set balance = 999 where id = '${walletId}'`);
    expect(await ledger.audit.findFaults()).toEqual([{ kind: 'balance_differs_from_entries', id: walletId }]);
    await sql(`update accounts set balance = 100 where id = '${walletId}'`);
  });
});
