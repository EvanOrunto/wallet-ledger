import { join } from 'node:path';
import { credentials, GrpcObject, loadPackageDefinition, Metadata, ServiceClientConstructor, ServiceError } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';

type Unary = (request: object, metadata: Metadata, callback: (error: ServiceError | null, response: Record<string, unknown>) => void) => void;

const PROTO = join(__dirname, '..', '..', 'proto', 'wallet', 'v1', 'wallet.proto');

export function walletClient(url: string) {
  const definition = loadSync(PROTO, { longs: String, enums: String, defaults: true });
  const root = loadPackageDefinition(definition) as unknown as { wallet: { v1: GrpcObject } };
  const Client = root.wallet.v1['WalletService'] as ServiceClientConstructor;
  const client = new Client(url, credentials.createInsecure());

  return {
    close: () => { client.close(); },
    call: (method: string, request: object, apiKey?: string) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const metadata = new Metadata();
        if (apiKey) metadata.set('authorization', `Bearer ${apiKey}`);
        const unary = (client[method] as unknown as Unary).bind(client);
        unary(request, metadata, (error, response) => { if (error) reject(error); else resolve(response); });
      }),
  };
}
