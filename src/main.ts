import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { HealthImplementation } from 'grpc-health-check';
import { AppModule } from './app.module';
import { validateEnvironment } from './config/environment';
import { grpcOptions } from './grpc.options';

async function bootstrap(): Promise<void> {
  const { GRPC_URL } = validateEnvironment(process.env);
  const health = new HealthImplementation({ '': 'NOT_SERVING' });
  const app = await NestFactory.createMicroservice(AppModule, {
    ...grpcOptions(GRPC_URL, health),
    logger: new ConsoleLogger({ json: true }),
  });
  app.enableShutdownHooks();
  await app.listen();
  health.setStatus('', 'SERVING');
  // Tell the load balancer first, so no new calls arrive while the current ones finish.
  process.once('SIGTERM', () => { health.setStatus('', 'NOT_SERVING'); });
}

void bootstrap();
