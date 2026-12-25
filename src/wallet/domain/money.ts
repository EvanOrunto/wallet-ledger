import { WalletError } from './wallet.errors';

/** The largest value a PostgreSQL bigint can hold. */
export const MAX_MINOR_UNITS = 9_223_372_036_854_775_807n;

/** An amount in minor units. BigInt, because a JavaScript number loses precision above 2^53. */
export interface Money {
  readonly minor: bigint;
  readonly currency: string;
}

export function positiveMoney(minor: bigint, currency: string): Money {
  if (minor <= 0n || minor > MAX_MINOR_UNITS) {
    throw new WalletError('INVALID_REQUEST', 'The amount must be a positive 64-bit number of minor units');
  }
  return { minor, currency };
}
