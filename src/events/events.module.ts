import { Module } from '@nestjs/common';
import { EventPublisher } from './event-publisher';
import { OutboxRelay } from './outbox.relay';
import { RabbitMqPublisher } from './rabbitmq.publisher';

@Module({
  providers: [OutboxRelay, { provide: EventPublisher, useClass: RabbitMqPublisher }],
})
export class EventsModule {}
