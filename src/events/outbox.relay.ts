import { setTimeout as sleep } from 'node:timers/promises';
import { LockMode } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment';
import { OutboxEntity } from '../wallet/infrastructure/ledger.entities';
import { EventPublisher } from './event-publisher';

const BATCH_SIZE = 100;
const IDLE_DELAY_MS = 500;
const MAX_FAILURE_DELAY_MS = 30_000;

/**
 * Sends events that were saved with the money. If the broker is down, wallets keep working
 * and the events wait. An event can be sent twice, never lost.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelay.name);
  private readonly stopping = new AbortController();
  private loop: Promise<void> = Promise.resolve();

  constructor(
    private readonly em: EntityManager,
    private readonly publisher: EventPublisher,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('OUTBOX_RELAY_ENABLED', { infer: true })) {
      this.loop = this.run();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping.abort();
    await this.loop;
  }

  /** Sends one batch and returns its size. Several instances can run this at once: each skips rows another holds. */
  async relayBatch(): Promise<number> {
    return this.em.fork().transactional(async (em) => {
      const rows = await em.find(
        OutboxEntity,
        { publishedAt: null },
        { lockMode: LockMode.PESSIMISTIC_PARTIAL_WRITE, orderBy: { id: 'asc' }, limit: BATCH_SIZE },
      );
      if (rows.length === 0) return 0;

      await this.publisher.publish(rows.map(({ eventId, type, payload }) => ({ id: eventId, type, payload })));
      await em.nativeUpdate(OutboxEntity, { id: { $in: rows.map(({ id }) => id) } }, { publishedAt: new Date() });
      return rows.length;
    });
  }

  private async run(): Promise<void> {
    let failures = 0;
    while (!this.stopping.signal.aborted) {
      try {
        const sent = await this.relayBatch();
        failures = 0;
        if (sent < BATCH_SIZE) await this.pause(IDLE_DELAY_MS);
      } catch (error) {
        failures += 1;
        this.logger.error(`Could not send events: ${error instanceof Error ? error.message : String(error)}`);
        await this.pause(Math.min(IDLE_DELAY_MS * 2 ** failures, MAX_FAILURE_DELAY_MS));
      }
    }
  }

  private async pause(milliseconds: number): Promise<void> {
    await sleep(milliseconds, undefined, { signal: this.stopping.signal }).catch(() => undefined);
  }
}
