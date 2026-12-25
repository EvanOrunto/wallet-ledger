# Design

## 1. The problem

Hold money for users in several currencies, and let other services deposit, withdraw and transfer it. Networks time out, callers retry and workers overlap, so any request can arrive twice or at the same moment as another. None of that may change what somebody is owed.

### Assumptions

Nobody was there to ask, so these are written down instead:

- Callers are other backend services, not browsers. An API gateway handles end users, TLS from outside and rate limits.
- One owner has one wallet per currency. There is no currency conversion.
- A deposit means the money has already arrived, and a withdrawal means it is about to leave. Talking to Paystack, Stripe or a bank belongs to a separate payments service.
- Fees, holds and frozen wallets are out of scope for now (see section 11).

## 2. The shape

Four tables:

| Table | Holds | Rule the database enforces |
| --- | --- | --- |
| `accounts` | Customer wallets, plus one settlement account per currency | A customer balance is never negative |
| `transactions` | One row per movement, with its idempotency key | One transaction per client and key |
| `entries` | Two rows per transaction, one negative and one positive | They add up to zero, and can never be edited |
| `outbox` | Events waiting to be sent | Saved in the same commit as the money |

The code points inwards. `domain` knows nothing about NestJS or SQL. `application` depends on ports (`LedgerUnitOfWork`, `WalletStore`, `LedgerAudit`), and `infrastructure` implements them. This is dependency inversion doing a real job: the unit tests replace the database with a 30-line fake.

## 3. Decisions

### Double entry instead of a balance column

A single balance tells you what someone has, but not why. With two entries per movement, every balance can be explained and checked.

- **Turned down:** updating a balance and writing a log line. The two can drift apart, and nothing would notice.
- **Cost:** more rows. The balance is also stored on the wallet, so reading it does not add up the whole history.
- **Check:** `npm run reconcile` proves that the stored balance and the entries agree.

### Row locks instead of optimistic versions

A movement takes `SELECT ... FOR UPDATE` on its wallets, reads the balances and writes the new ones.

- **Turned down:** a version column with retries. It suits records that rarely collide. On a busy wallet most attempts would lose the race and start again, which is slower exactly when load is highest.
- **Turned down:** `SERIALIZABLE` isolation. It is correct, but any transaction can fail at commit, so every caller pays for retries.
- **Cost:** movements on one wallet run one at a time. That limit is per wallet, not for the whole system.
- **Deadlocks:** wallets are always locked in id order, so A paying B and B paying A queue up. If PostgreSQL still reports a deadlock or a serialization failure, the unit of work tries again, up to three attempts.

### The database decides whether a key is new

Looking up a key and then inserting it leaves a gap where two requests both see nothing. Instead, the insert says `ON CONFLICT DO NOTHING` against a unique constraint. Exactly one request gets a row back. The other waits, then reads the finished transaction.

- Each key is stored with a hash of its request, so the same key with a different amount is an error and not a silent replay.
- Keys belong to a client, so two services cannot collide.
- A refused request rolls back its claim. If a withdrawal fails for lack of funds, the same key can succeed later.

### No stored balance for the settlement account

Every deposit and withdrawal touches the settlement account. If it had a stored balance, all of them would queue for one row, and the whole platform would move at the speed of a single lock. Its balance is worked out from entries when somebody needs it.

### An outbox instead of publishing directly

Publishing after the commit can lose an event if the process dies in between. Publishing before it can announce money that never moved. So the event is saved in the same commit, and a relay sends it afterwards.

- **Guarantee:** at least once. A crash between sending and marking sends it again, with the same `messageId`, so consumers must drop repeats.
- **No ordering promise** once more than one instance runs. Events carry `occurredAt`, and consumers should not assume order.
- **Why events and not a gRPC call:** a slow notification service must never hold up a payment.

### Rules repeated in the database

The checks for negative balances, unbalanced transactions and edited entries exist in both places. The application gives a clear error. The database protects the books from scripts, consoles and future bugs. The cost is one small query per entry at commit.

### Amounts are whole numbers

Minor units, `int64` on the wire, `bigint` in PostgreSQL and `BigInt` in TypeScript. JavaScript numbers lose precision above 2^53, so an amount never passes through one.

### What was left out on purpose

- **CQRS and event sourcing:** the entries already are an append-only history. A second model would add work and answer no new question.
- **A Redis balance cache:** a balance read is one primary-key lookup, and a stale balance is worse than a slow one.
- **Separate strategy classes for deposit, withdrawal and transfer:** they are one operation with different ends, so they share one method.

## 4. Failure handling

| What happens | What the caller sees | `error-code` |
| --- | --- | --- |
| Bad input, unknown currency, wrong currency | `INVALID_ARGUMENT` | `INVALID_REQUEST`, `UNSUPPORTED_CURRENCY`, `CURRENCY_MISMATCH`, `SAME_WALLET` |
| No such wallet | `NOT_FOUND` | `WALLET_NOT_FOUND` |
| Not enough money, or more than a wallet can hold | `FAILED_PRECONDITION` | `INSUFFICIENT_FUNDS`, `BALANCE_LIMIT_EXCEEDED` |
| Key reused for something else | `ALREADY_EXISTS` | `IDEMPOTENCY_KEY_REUSED` |
| Missing or wrong API key, or no permission | `UNAUTHENTICATED`, `PERMISSION_DENIED` | |
| Lock timeout, database restarting | `UNAVAILABLE`: retry with the same key | |
| A bug | `INTERNAL`, with details only in the log | |

- **The reply is lost after the commit:** the caller retries with the same key and gets the original transaction.
- **RabbitMQ is down:** wallets keep working and events wait in the table. The relay backs off to 30 seconds at most.
- **PostgreSQL is down:** calls fail quickly. Nothing is written halfway.
- **Shutdown:** the health check turns to `NOT_SERVING`, calls in progress finish, and the relay completes its batch.

## 5. Security

- API keys are stored as SHA-256 hashes and compared in constant time. They are long random values, so a slow password hash would add delay without adding safety.
- Each key has scopes. A handler that declares no scope is closed to everyone, so forgetting one fails safely.
- The caller's identity comes from the key. Nothing in the request can change it.
- All SQL uses bound parameters. Input is validated before it reaches a use case, and messages are capped at 64 KB.
- Logs name the method, client and duration, never amounts or keys.
- **Before production:** TLS between services (a mesh or gRPC credentials), and a database role that can only `INSERT` and `SELECT` on `entries`.

## 6. Performance

- A transfer is one round of short statements on indexed rows. No query inside it grows with history.
- History is paged by entry id, not by offset, so page 1,000 costs the same as page 1. It is safe because entries for one wallet are written under its lock, so their ids only go up.
- `outbox_waiting` is a partial index, so finding unsent events stays fast as sent ones pile up.
- **First bottleneck:** a single wallet that everybody pays into, such as a large merchant. See section 11.

## 7. Scaling

The service keeps no state in memory, so more instances can be added behind a load balancer. Relays share work with `SKIP LOCKED`. The next limit is PostgreSQL writes: partition `entries` by month first, and split by wallet only when that is not enough, because a transfer across two databases needs a saga.

## 8. Tests

The integration tests use real PostgreSQL and RabbitMQ, because the promises here depend on how those behave. A mock would only confirm my own assumptions.

| Risk | Test |
| --- | --- |
| Overspending | 50 withdrawals at once, with money for 10 |
| Paying twice | One request sent 30 times at once |
| Deadlock | 60 transfers in opposite directions |
| Money created or lost | 400 random transfers, then the total is compared |
| Events lost or repeated | The broker fails, then 4 relays share 250 events |
| Books edited by hand | Direct SQL tries to break each rule |

After every ledger test, the audit runs and must find nothing.

## 9. Running it

- Migrations run as a separate step (`npm run migrate`), never at startup, so two new instances cannot race.
- Run `npm run reconcile` on a schedule, on a read replica once the tables are large, and alert when it exits with 1.
- Watch the number of waiting events, the age of the oldest one, and how often callers get `UNAVAILABLE`.

## 10. SOLID, where it earned its place

- **Single responsibility:** the domain decides, the session writes, the filter translates errors.
- **Open/closed:** a new movement type is a new caller of `move`, not a change to locking or idempotency.
- **Interface segregation:** reading wallets, moving money and auditing are three ports, so the audit command never sees a method that writes.
- **Dependency inversion:** use cases depend on ports, so the tests and the command line reuse them without NestJS.

## 11. What I would add next

1. **Holds:** reserve money for a card payment, then capture or release it.
2. **Reversals:** a transaction that points at the one it corrects.
3. **Wallet freezes**, with a reason and an audit trail.
4. **Metrics and tracing** with OpenTelemetry.
5. **Busy wallets:** let a merchant wallet collect credits as entries and fold them into the balance in batches. Credits would stop queueing, and the balance would be a few seconds behind.
6. **Clearing the outbox:** delete sent events after a set time.
