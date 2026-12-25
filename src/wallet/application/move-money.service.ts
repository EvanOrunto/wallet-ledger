import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Account, CustomerAccount, postMovement, Transaction, TransactionType } from '../domain/ledger';
import { Money } from '../domain/money';
import { WalletError } from '../domain/wallet.errors';
import { LedgerSession, LedgerUnitOfWork } from './ports';

interface MoveCommand {
  readonly clientId: string;
  readonly idempotencyKey: string;
  readonly amount: Money;
}

export type WalletCommand = MoveCommand & { readonly walletId: string };
export type TransferCommand = MoveCommand & { readonly fromWalletId: string; readonly toWalletId: string };

export interface MoveResult {
  readonly transaction: Transaction;
  readonly replayed: boolean;
}

interface Movement extends MoveCommand {
  readonly type: TransactionType;
  /** Null means the money comes from, or goes to, somewhere outside the platform. */
  readonly fromWalletId: string | null;
  readonly toWalletId: string | null;
}

@Injectable()
export class MoveMoneyService {
  constructor(private readonly unitOfWork: LedgerUnitOfWork) {}

  deposit({ walletId, ...command }: WalletCommand): Promise<MoveResult> {
    return this.move({ ...command, type: 'deposit', fromWalletId: null, toWalletId: walletId });
  }

  withdraw({ walletId, ...command }: WalletCommand): Promise<MoveResult> {
    return this.move({ ...command, type: 'withdrawal', fromWalletId: walletId, toWalletId: null });
  }

  transfer(command: TransferCommand): Promise<MoveResult> {
    return this.move({ ...command, type: 'transfer' });
  }

  /**
   * The order matters. Wallets are locked first, so the balances read here are still true at commit.
   * The key is claimed second, so a retry that waited for the lock finds the finished transaction.
   */
  private move(movement: Movement): Promise<MoveResult> {
    const requestHash = hashOf(movement);

    return this.unitOfWork.run(async (session) => {
      const [from, to] = await this.loadAccounts(session, movement);
      const claim = await session.claim({
        clientId: movement.clientId,
        idempotencyKey: movement.idempotencyKey,
        requestHash,
        type: movement.type,
        amount: movement.amount,
        fromAccountId: from.id,
        toAccountId: to.id,
      });

      if (!claim.isNew) {
        if (claim.requestHash !== requestHash) {
          throw new WalletError('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used for a different request');
        }
        return { transaction: claim.transaction, replayed: true };
      }

      await session.record(claim.transaction, postMovement(from, to, movement.amount));
      return { transaction: claim.transaction, replayed: false };
    });
  }

  private async loadAccounts(session: LedgerSession, movement: Movement): Promise<[Account, Account]> {
    const { fromWalletId, toWalletId, amount } = movement;
    if (fromWalletId === toWalletId) {
      throw new WalletError('SAME_WALLET', 'Money cannot be moved from a wallet to itself');
    }
    const wallets = await session.lockWallets([fromWalletId, toWalletId].filter((id) => id !== null));
    const resolve = (id: string | null): Promise<Account> | Account =>
      id === null ? session.settlementAccount(amount.currency) : existing(wallets, id);

    return [await resolve(fromWalletId), await resolve(toWalletId)];
  }
}

function existing(wallets: ReadonlyMap<string, CustomerAccount>, id: string): CustomerAccount {
  const wallet = wallets.get(id);
  if (!wallet) {
    throw new WalletError('WALLET_NOT_FOUND', `Wallet ${id} does not exist`);
  }
  return wallet;
}

function hashOf({ type, amount, fromWalletId, toWalletId }: Movement): string {
  const request = [type, amount.minor.toString(), amount.currency, fromWalletId, toWalletId];
  return createHash('sha256').update(JSON.stringify(request)).digest('hex');
}
