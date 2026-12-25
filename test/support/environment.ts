import { createHash } from 'node:crypto';

/** Runs before any import, because ConfigModule reads the environment as soon as it is loaded. */
export const WRITER_KEY = 'writer-key';
export const READER_KEY = 'reader-key';
export const TEST_DATABASE_URL = process.env['TEST_DATABASE_URL'] ?? 'postgresql://wallet:wallet@localhost:5432/wallet';
export const TEST_RABBITMQ_URL = process.env['TEST_RABBITMQ_URL'] ?? 'amqp://guest:guest@localhost:5672';

const sha256 = (key: string) => createHash('sha256').update(key).digest('hex');

Object.assign(process.env, {
  DATABASE_URL: TEST_DATABASE_URL,
  RABBITMQ_URL: TEST_RABBITMQ_URL,
  OUTBOX_RELAY_ENABLED: 'false',
  API_CLIENTS: JSON.stringify([
    { id: 'writer', keySha256: sha256(WRITER_KEY), scopes: ['wallet:read', 'wallet:write'] },
    { id: 'reader', keySha256: sha256(READER_KEY), scopes: ['wallet:read'] },
  ]),
});
