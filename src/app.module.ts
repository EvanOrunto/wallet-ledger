import { MikroOrmModule } from '@mikro-orm/nestjs';
import { PostgreSqlDriver } from '@mikro-orm/postgresql';
import { Module, ValidationError, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ApiKeyGuard } from './common/api-key.guard';
import { GrpcExceptionFilter } from './common/grpc-exception.filter';
import { RequestLogInterceptor } from './common/request-log.interceptor';
import { databaseOptions } from './config/database';
import { Environment, validateEnvironment } from './config/environment';
import { EventsModule } from './events/events.module';
import { WalletError } from './wallet/domain/wallet.errors';
import { WalletModule } from './wallet/wallet.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    MikroOrmModule.forRootAsync({
      driver: PostgreSqlDriver,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) => ({
        ...databaseOptions(config.get('DATABASE_URL', { infer: true }), config.get('DATABASE_POOL_SIZE', { infer: true })),
        registerRequestContext: false,
      }),
    }),
    WalletModule,
    EventsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    { provide: APP_INTERCEPTOR, useClass: RequestLogInterceptor },
    { provide: APP_FILTER, useClass: GrpcExceptionFilter },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({ transform: true, whitelist: true, exceptionFactory: toInvalidRequest }),
    },
  ],
})
export class AppModule {}

function toInvalidRequest(errors: ValidationError[]): WalletError {
  return new WalletError('INVALID_REQUEST', errors.flatMap(messagesOf).join('; '));
}

function messagesOf({ constraints = {}, children = [] }: ValidationError): string[] {
  return [...Object.values(constraints), ...children.flatMap(messagesOf)];
}
