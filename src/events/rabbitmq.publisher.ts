import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChannelModel, connect, ConfirmChannel } from 'amqplib';
import { Environment } from '../config/environment';
import { EventPublisher, OutgoingEvent } from './event-publisher';

export const EXCHANGE = 'wallet.events';
const CONNECT_TIMEOUT_MS = 5_000;

@Injectable()
export class RabbitMqPublisher extends EventPublisher implements OnApplicationShutdown {
  private readonly logger = new Logger(RabbitMqPublisher.name);
  private connection: ChannelModel | undefined;
  private channel: ConfirmChannel | undefined;

  constructor(private readonly config: ConfigService<Environment, true>) {
    super();
  }

  async publish(events: readonly OutgoingEvent[]): Promise<void> {
    const channel = this.channel ?? (await this.open());
    for (const event of events) {
      channel.publish(EXCHANGE, event.type, Buffer.from(JSON.stringify(event.payload)), {
        persistent: true,
        contentType: 'application/json',
        messageId: event.id,
        type: event.type,
      });
    }
    await channel.waitForConfirms();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.connection?.close().catch(() => undefined);
  }

  private async open(): Promise<ConfirmChannel> {
    const connection = await connect(this.config.get('RABBITMQ_URL', { infer: true }), { timeout: CONNECT_TIMEOUT_MS });
    // Forget a broken connection, so the next publish opens a new one.
    const forget = (): void => {
      this.connection = undefined;
      this.channel = undefined;
    };
    connection.on('error', (error: Error) => { this.logger.warn(`RabbitMQ connection failed: ${error.message}`); });
    connection.on('close', forget);

    const channel = await connection.createConfirmChannel();
    channel.on('error', (error: Error) => { this.logger.warn(`RabbitMQ channel failed: ${error.message}`); });
    channel.on('close', forget);
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true });

    this.connection = connection;
    this.channel = channel;
    return channel;
  }
}
