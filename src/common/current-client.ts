import { Metadata } from '@grpc/grpc-js';
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

// Kept beside the request, not inside its metadata, so a caller cannot forge it.
const clients = new WeakMap<Metadata, string>();

export function rememberClient(metadata: Metadata, clientId: string): void {
  clients.set(metadata, clientId);
}

export function clientOf(metadata: Metadata): string | undefined {
  return clients.get(metadata);
}

/** The id of the authenticated caller. */
export const CurrentClient = createParamDecorator((_: unknown, context: ExecutionContext): string => {
  const clientId = clientOf(context.switchToRpc().getContext<Metadata>());
  if (clientId === undefined) {
    throw new Error('CurrentClient was used on a handler that ApiKeyGuard does not protect');
  }
  return clientId;
});
