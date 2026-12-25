# wallet-ledger

A wallet service that keeps two promises, even when requests overlap, repeat or fail halfway:

1. **A payment happens once.** Send the same request 20 times and the money moves one time.
2. **The books always balance.** Every movement is two entries that cancel out, and PostgreSQL itself refuses anything else.

Built with NestJS, TypeScript, gRPC, PostgreSQL and MikroORM. Events go out through RabbitMQ.

```
1. The same deposit of 1000 arrives 20 times at once
   moved money: 1, replays: 19, balance: 1000
2. Fifty withdrawals of 100 arrive at once, with money for ten
   paid: 10, refused: 40 (INSUFFICIENT_FUNDS), balance: 0
```

That is the output of `npm run demo` against a running service.

## Run it

You need Node.js 22.9 or later and Docker.

```sh
npm install
docker compose up -d --wait
cp .env.example .env      # on Windows: copy .env.example .env
npm run migrate
npm start
```

Then, in a second terminal:

```sh
npm run demo
```

## How one transfer works

```mermaid
sequenceDiagram
    participant C as Caller
    participant S as Wallet service
    participant P as PostgreSQL
    participant R as RabbitMQ
    C->>S: Transfer(key, from, to, amount)
    S->>P: begin
    S->>P: lock both wallets, lowest id first
    S->>P: claim the idempotency key
    alt key already used
        P-->>S: the original transaction
        S-->>C: original transaction, replayed = true
    else first time
        S->>P: two entries, two balances, one event
        S->>P: commit
        S-->>C: transaction, replayed = false
    end
    Note over S,R: later, in the background
    S->>P: read unsent events
    S->>R: publish, wait for confirmation
    S->>P: mark as sent
```

## Where things are

```
proto/wallet/v1/          the contract other services build against
src/wallet/domain/        the money rules. Plain functions, no framework
src/wallet/application/   the use cases, and the ports they need
src/wallet/infrastructure/ PostgreSQL behind those ports
src/wallet/presentation/  gRPC in, gRPC out
src/events/               the outbox relay and RabbitMQ
src/common/               API keys, error translation, request log
src/migrations/           tables, constraints and triggers
test/unit/                rules and use cases, no database
test/integration/         real PostgreSQL, real RabbitMQ, real gRPC calls
```

If you have five minutes, read [`ledger.ts`](src/wallet/domain/ledger.ts), then [`move-money.service.ts`](src/wallet/application/move-money.service.ts), then [`ledger.spec.ts`](test/integration/ledger.spec.ts).

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run test:integration` | Tests against PostgreSQL and RabbitMQ. **Empties the database it is pointed at** |
| `npm run reconcile` | Compares every balance with its entries. Exits with 1 if they differ |
| `npm run lint`, `npm run typecheck` | Static checks |

## Why it is built this way

[docs/DESIGN.md](docs/DESIGN.md) covers the decisions, what I turned down, and what I would add next.
