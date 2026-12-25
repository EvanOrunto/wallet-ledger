import { validateEnvironment } from '../../src/config/environment';

const valid = {
  DATABASE_URL: 'postgresql://localhost/wallet',
  RABBITMQ_URL: 'amqp://localhost',
  API_CLIENTS: JSON.stringify([{ id: 'shop', keySha256: 'a'.repeat(64), scopes: ['wallet:read'] }]),
};

describe('validateEnvironment', () => {
  it('fills in safe defaults', () => {
    expect(validateEnvironment(valid)).toMatchObject({ GRPC_URL: '0.0.0.0:50051', DATABASE_POOL_SIZE: 10, OUTBOX_RELAY_ENABLED: true });
  });

  it('can switch the relay off', () => {
    expect(validateEnvironment({ ...valid, OUTBOX_RELAY_ENABLED: 'false' }).OUTBOX_RELAY_ENABLED).toBe(false);
  });

  it.each([
    ['a missing database', { DATABASE_URL: undefined }],
    ['a pool size that is not a number', { DATABASE_POOL_SIZE: 'many' }],
    ['no API clients', { API_CLIENTS: '[]' }],
    ['a raw key where a hash belongs', { API_CLIENTS: JSON.stringify([{ id: 'shop', keySha256: 'secret-key', scopes: ['wallet:read'] }]) }],
    ['an unknown scope', { API_CLIENTS: JSON.stringify([{ id: 'shop', keySha256: 'a'.repeat(64), scopes: ['admin'] }]) }],
  ])('refuses %s', (_, change) => {
    expect(() => validateEnvironment({ ...valid, ...change })).toThrow('Invalid configuration');
  });

  it('never repeats a value in the error', () => {
    const withPassword = { ...valid, DATABASE_URL: 'postgresql://user:hunter2@host/db', API_CLIENTS: '[]' };
    expect(() => validateEnvironment(withPassword)).toThrow(/^Invalid configuration: API_CLIENTS$/);
  });
});
