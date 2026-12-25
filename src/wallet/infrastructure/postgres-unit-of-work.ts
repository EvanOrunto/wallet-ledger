import { setTimeout as sleep } from 'node:timers/promises';
import { DeadlockException, DriverException } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { Injectable, Logger } from '@nestjs/common';
import { LedgerSession, LedgerUnitOfWork } from '../application/ports';
import { PostgresLedgerSession } from './postgres-ledger-session';

const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 20;
const SERIALIZATION_FAILURE = '40001';

@Injectable()
export class PostgresUnitOfWork extends LedgerUnitOfWork {
  private readonly logger = new Logger(PostgresUnitOfWork.name);

  constructor(private readonly em: EntityManager) {
    super();
  }

  async run<T>(work: (session: LedgerSession) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        // A fresh fork each time, so nothing cached by a failed attempt leaks into the next.
        return await this.em.fork().transactional((em) => work(new PostgresLedgerSession(em)));
      } catch (error) {
        if (attempt === MAX_ATTEMPTS || !isWorthRetrying(error)) throw error;
        this.logger.warn(`Transaction attempt ${attempt} hit a conflict, trying again`);
        await sleep(BASE_DELAY_MS * 2 ** attempt * Math.random());
      }
    }
  }
}

/** Only failures where PostgreSQL promises that nothing was written. */
function isWorthRetrying(error: unknown): boolean {
  return error instanceof DeadlockException || (error instanceof DriverException && error.code === SERIALIZATION_FAILURE);
}
