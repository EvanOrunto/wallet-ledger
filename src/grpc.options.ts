import { join } from 'node:path';
import { Server } from '@grpc/grpc-js';
import { GrpcOptions, Transport } from '@nestjs/microservices';
import { HealthImplementation } from 'grpc-health-check';

const MAX_MESSAGE_BYTES = 64 * 1024;

export function grpcOptions(url: string, health: HealthImplementation): GrpcOptions {
  return {
    transport: Transport.GRPC,
    options: {
      url,
      package: 'wallet.v1',
      protoPath: join(__dirname, '..', 'proto', 'wallet', 'v1', 'wallet.proto'),
      loader: { longs: String, enums: String, defaults: true },
      maxReceiveMessageLength: MAX_MESSAGE_BYTES,
      gracefulShutdown: true,
      onLoadPackageDefinition: (_, server: Server) => { health.addToServer(server); },
    },
  };
}
