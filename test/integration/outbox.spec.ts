import { ConfigService } from '@nestjs/config';
import { connect } from 'amqplib';
import { Environment } from '../../src/config/environment';
import { EventPublisher, OutgoingEvent } from '../../src/events/event-publisher';
import { OutboxRelay } from '../../src/events/outbox.relay';
import { EXCHANGE, RabbitMqPublisher } from '../../src/events/rabbitmq.publisher';
import { fundedWallet, Ledger, newKey, ngn, openLedger } from '../support/database';
import { TEST_RABBITMQ_URL } from '../support/environment';

const config = new ConfigService<Environment, true>({ RABBITMQ_URL: TEST_RABBITMQ_URL, OUTBOX_RELAY_ENABLED: false });

class RecordingPublisher extends EventPublisher {
  readonly sent: OutgoingEvent[] = [];
  broken = false;
  publish(events: readonly OutgoingEvent[]): Promise<void> {
    if (this.broken) return Promise.reject(new Error('broker is down'));
    this.sent.push(...events);
    return Promise.resolve();
  }
}

describe('the outbox', () => {
  let ledger: Ledger;

  beforeAll(async () => { ledger = await openLedger(); });
  afterAll(async () => { await ledger.orm.close(true); });
  beforeEach(async () => { await ledger.empty(); });

  const deposits = async (count: number) => {
    const walletId = await fundedWallet(ledger, 'ada', 0n);
    for (let i = 0; i < count; i += 1) {
      await ledger.money.deposit({ clientId: 'test', idempotencyKey: newKey(), walletId, amount: ngn(1n) });
    }
    return walletId;
  };

  it('holds no event for a refused movement', async () => {
    const walletId = await fundedWallet(ledger, 'ada', 0n);
    await expect(
      ledger.money.withdraw({ clientId: 'test', idempotencyKey: newKey(), walletId, amount: ngn(1n) }),
    ).rejects.toThrow();
    const relay = new OutboxRelay(ledger.orm.em, new RecordingPublisher(), config);
    expect(await relay.relayBatch()).toBe(0);
  });

  it('keeps events while the broker is down, then sends them', async () => {
    await deposits(3);
    const publisher = new RecordingPublisher();
    const relay = new OutboxRelay(ledger.orm.em, publisher, config);

    publisher.broken = true;
    await expect(relay.relayBatch()).rejects.toThrow('broker is down');
    publisher.broken = false;

    expect(await relay.relayBatch()).toBe(3);
    expect(await relay.relayBatch()).toBe(0);
  });

  it('sends each event once when several relays run together', async () => {
    await deposits(250);
    const publisher = new RecordingPublisher();
    const relays = Array.from({ length: 4 }, () => new OutboxRelay(ledger.orm.em, publisher, config));

    await Promise.all(relays.map(async (relay) => { while ((await relay.relayBatch()) > 0); }));
    // A relay can find every waiting row held by another and stop early, so finish what is left.
    while ((await relays[0]?.relayBatch() ?? 0) > 0);

    expect(publisher.sent).toHaveLength(250);
    expect(new Set(publisher.sent.map(({ id }) => id)).size).toBe(250);
  });

  it('delivers to RabbitMQ, and reconnects after the connection drops', async () => {
    const connection = await connect(TEST_RABBITMQ_URL);
    const channel = await connection.createChannel();
    await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
    const { queue } = await channel.assertQueue('', { exclusive: true });
    await channel.bindQueue(queue, EXCHANGE, 'wallet.transaction.#');

    const publisher = new RabbitMqPublisher(config);
    const relay = new OutboxRelay(ledger.orm.em, publisher, config);
    const walletId = await deposits(1);
    await relay.relayBatch();
    const message = await channel.get(queue);

    expect(message && message.properties.type).toBe('wallet.transaction.posted.v1');
    expect(message && JSON.parse(message.content.toString())).toMatchObject({ transactionType: 'deposit', amountMinor: '1', fromWalletId: null, toWalletId: walletId });

    await publisher.onApplicationShutdown();
    await deposits(1);
    expect(await relay.relayBatch()).toBe(1);
    expect(await channel.get(queue)).toBeTruthy();

    await publisher.onApplicationShutdown();
    await connection.close();
  });
});
