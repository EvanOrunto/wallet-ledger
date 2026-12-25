import { MoveMoneyService } from '../../src/wallet/application/move-money.service';
import { ClaimResult, LedgerSession, LedgerUnitOfWork, TransactionClaim } from '../../src/wallet/application/ports';
import { CustomerAccount } from '../../src/wallet/domain/ledger';

const wallet: CustomerAccount = { kind: 'customer', id: 'w1', ownerId: 'o1', currency: 'NGN', balance: 50n, createdAt: new Date(0) };
const command = { clientId: 'shop', idempotencyKey: 'order-0001', walletId: 'w1', amount: { minor: 20n, currency: 'NGN' } };

/** Remembers claims, which is all these tests need. The real locking is tested against PostgreSQL. */
class FakeSession implements LedgerSession {
  readonly steps: string[] = [];
  private readonly claims = new Map<string, ClaimResult>();

  lockWallets(ids: readonly string[]) {
    this.steps.push('lock');
    return Promise.resolve(new Map(ids.filter((id) => id === wallet.id).map((id) => [id, wallet])));
  }
  settlementAccount(currency: string) {
    return Promise.resolve({ kind: 'settlement' as const, id: 'outside', currency });
  }
  claim(claim: TransactionClaim): Promise<ClaimResult> {
    this.steps.push('claim');
    const existing = this.claims.get(claim.idempotencyKey);
    if (existing) return Promise.resolve({ ...existing, isNew: false });
    const result: ClaimResult = {
      isNew: true,
      requestHash: claim.requestHash,
      transaction: { id: 't1', type: claim.type, amount: claim.amount, fromWalletId: 'w1', toWalletId: null, createdAt: new Date(0) },
    };
    this.claims.set(claim.idempotencyKey, result);
    return Promise.resolve(result);
  }
  record() {
    this.steps.push('record');
    return Promise.resolve();
  }
}

function setup() {
  const session = new FakeSession();
  const unitOfWork: LedgerUnitOfWork = { run: (work) => work(session) };
  return { session, service: new MoveMoneyService(unitOfWork) };
}

describe('MoveMoneyService', () => {
  it('locks, then claims the key, then records', async () => {
    const { session, service } = setup();
    await expect(service.withdraw(command)).resolves.toMatchObject({ replayed: false, transaction: { id: 't1' } });
    expect(session.steps).toEqual(['lock', 'claim', 'record']);
  });

  it('records nothing for a retry', async () => {
    const { session, service } = setup();
    await service.withdraw(command);
    await expect(service.withdraw(command)).resolves.toMatchObject({ replayed: true, transaction: { id: 't1' } });
    expect(session.steps.filter((step) => step === 'record')).toHaveLength(1);
  });

  it('refuses a used key on a different amount', async () => {
    const { service } = setup();
    await service.withdraw(command);
    await expect(service.withdraw({ ...command, amount: { minor: 21n, currency: 'NGN' } })).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('never claims a key for a wallet that does not exist', async () => {
    const { session, service } = setup();
    await expect(service.withdraw({ ...command, walletId: 'nobody' })).rejects.toMatchObject({ code: 'WALLET_NOT_FOUND' });
    expect(session.steps).toEqual(['lock']);
  });
});
