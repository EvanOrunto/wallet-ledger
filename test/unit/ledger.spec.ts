import { CustomerAccount, postMovement, SettlementAccount } from '../../src/wallet/domain/ledger';
import { MAX_MINOR_UNITS, positiveMoney } from '../../src/wallet/domain/money';
import { WalletError } from '../../src/wallet/domain/wallet.errors';

const wallet = (id: string, balance: bigint, currency = 'NGN'): CustomerAccount => ({
  kind: 'customer', id, ownerId: `owner-of-${id}`, currency, balance, createdAt: new Date(0),
});
const outside: SettlementAccount = { kind: 'settlement', id: 'outside', currency: 'NGN' };
/** The code of the refusal, or undefined if there was none. */
const refusalOf = (action: () => unknown): string | undefined => {
  try {
    action();
    return undefined;
  } catch (error) {
    return (error as WalletError).code;
  }
};
const ngn = (minor: bigint) => positiveMoney(minor, 'NGN');

describe('postMovement', () => {
  it('writes two entries that cancel out', () => {
    expect(postMovement(wallet('a', 100n), wallet('b', 5n), ngn(30n))).toEqual([
      { accountId: 'a', amount: -30n, balanceAfter: 70n },
      { accountId: 'b', amount: 30n, balanceAfter: 35n },
    ]);
  });

  it('allows the last kobo to leave', () => {
    expect(postMovement(wallet('a', 30n), outside, ngn(30n))[0].balanceAfter).toBe(0n);
  });

  it('refuses one kobo more than the balance', () => {
    expect(refusalOf(() => postMovement(wallet('a', 30n), outside, ngn(31n)))).toBe('INSUFFICIENT_FUNDS');
  });

  it('keeps no balance for the outside world', () => {
    expect(postMovement(outside, wallet('a', 0n), ngn(10n))[0]).toEqual({ accountId: 'outside', amount: -10n, balanceAfter: null });
  });

  it('refuses to mix currencies', () => {
    expect(refusalOf(() => postMovement(wallet('a', 100n), wallet('b', 0n, 'USD'), ngn(10n)))).toBe('CURRENCY_MISMATCH');
  });

  it('refuses a wallet paying itself', () => {
    expect(refusalOf(() => postMovement(wallet('a', 100n), wallet('a', 100n), ngn(10n)))).toBe('SAME_WALLET');
  });

  it('refuses a balance the database could not store', () => {
    expect(refusalOf(() => postMovement(outside, wallet('a', MAX_MINOR_UNITS), ngn(1n)))).toBe('BALANCE_LIMIT_EXCEEDED');
  });
});

describe('positiveMoney', () => {
  it.each([0n, -1n, MAX_MINOR_UNITS + 1n])('refuses %s', (minor) => {
    expect(refusalOf(() => positiveMoney(minor, 'NGN'))).toBe('INVALID_REQUEST');
  });
});
