import { createHash, timingSafeEqual } from 'node:crypto';
import { Metadata, status } from '@grpc/grpc-js';
import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { RpcException } from '@nestjs/microservices';
import { ApiClient, Environment, Scope } from '../config/environment';
import { rememberClient } from './current-client';

const REQUIRED_SCOPE = 'required-scope';
const BEARER = /^Bearer (\S+)$/;

export const RequireScope = (scope: Scope): MethodDecorator => SetMetadata(REQUIRED_SCOPE, scope);

/** Knows who is calling and what they may do. A handler with no declared scope is closed to everyone. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const metadata = context.switchToRpc().getContext<Metadata>();
    const client = this.identify(metadata);
    if (!client) {
      throw new RpcException({ code: status.UNAUTHENTICATED, message: 'A valid API key is required' });
    }
    const scope = this.reflector.get<Scope | undefined>(REQUIRED_SCOPE, context.getHandler());
    if (!scope || !client.scopes.includes(scope)) {
      throw new RpcException({ code: status.PERMISSION_DENIED, message: 'This API key may not do that' });
    }
    rememberClient(metadata, client.id);
    return true;
  }

  private identify(metadata: Metadata): ApiClient | undefined {
    const key = BEARER.exec(String(metadata.get('authorization')[0] ?? ''))?.[1];
    if (!key) return undefined;
    const presented = createHash('sha256').update(key).digest();
    return this.config
      .get('API_CLIENTS', { infer: true })
      .find((client) => timingSafeEqual(presented, Buffer.from(client.keySha256, 'hex')));
  }
}
