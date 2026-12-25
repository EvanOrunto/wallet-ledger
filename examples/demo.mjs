// Shows the two promises this service makes. Start the service first, then: npm run demo
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';

const proto = fileURLToPath(new URL('../proto/wallet/v1/wallet.proto', import.meta.url));
const { wallet } = grpc.loadPackageDefinition(loadSync(proto, { longs: String, enums: String, defaults: true }));
const client = new wallet.v1.WalletService(process.env.DEMO_URL ?? 'localhost:50051', grpc.credentials.createInsecure());

const metadata = new grpc.Metadata();
metadata.set('authorization', 'Bearer local-demo-key');
const call = (method, request) =>
  new Promise((resolve, reject) => {
    client[method](request, metadata, (error, response) => (error ? reject(error) : resolve(response)));
  });
const ngn = (amountMinor) => ({ amountMinor, currency: 'NGN' });
const balance = async (walletId) => (await call('getWallet', { walletId })).balance.amountMinor;

const ada = await call('createWallet', { ownerId: `ada-${randomUUID()}`, currency: 'NGN' });
const deposit = { idempotencyKey: randomUUID(), walletId: ada.id, amount: ngn(1000) };

console.log('1. The same deposit of 1000 arrives 20 times at once');
const deposits = await Promise.all(Array.from({ length: 20 }, () => call('deposit', deposit)));
console.log(`   moved money: ${deposits.filter((d) => !d.replayed).length}, replays: ${deposits.filter((d) => d.replayed).length}, balance: ${await balance(ada.id)}`);

console.log('2. Fifty withdrawals of 100 arrive at once, with money for ten');
const withdrawals = await Promise.allSettled(
  Array.from({ length: 50 }, () => call('withdraw', { idempotencyKey: randomUUID(), walletId: ada.id, amount: ngn(100) })),
);
const refused = withdrawals.filter((w) => w.status === 'rejected');
console.log(`   paid: ${50 - refused.length}, refused: ${refused.length} (${[...new Set(refused.map((w) => w.reason.metadata?.get('error-code')[0]))]}), balance: ${await balance(ada.id)}`);

client.close();
