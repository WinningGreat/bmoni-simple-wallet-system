# Ledger-Based Wallet & Transfer Service

A production-ready ledger-based wallet and transfer service built with NestJS, TypeORM, and PostgreSQL. This service implements a strict ledger architecture where all balances are derived from immutable ledger entries.

## Features

- **Ledger-First Architecture**: All balances computed from ledger entries, never stored
- **Idempotency**: All write operations support idempotency keys
- **Atomic Transfers**: Database transactions with row-level locking ensure consistency
- **Modular Design**: Clean module boundaries with no circular dependencies
- **Comprehensive Testing**: Unit tests and E2E tests including concurrency scenarios
- **API Documentation**: OpenAPI/Swagger documentation
- **Docker Support**: Docker Compose setup for easy local development

## Architecture Overview

The system uses a **layered module architecture** where dependencies flow in one direction only:

```
Transaction Module (Level 3)
    ↓
Wallet Module (Level 2) + Idempotency Module (Level 1)
    ↓
Ledger Module (Level 1) + User Module (Level 1)
    ↓
Common Module (Level 0)
```

### Module Structure

- **Common Module**: Shared infrastructure (filters, interceptors, types, utilities)
- **Ledger Module**: Core ledger operations (append-only entries, balance calculation)
- **User Module**: User management
- **Idempotency Module**: Idempotency key management
- **Wallet Module**: Wallet management and balance queries
- **Transaction Module**: Funding and transfer operations

### Database Schema

- `users`: User accounts
- `wallets`: Wallet metadata (NO balance field)
- `ledger_entries`: Immutable ledger entries (source of truth)
- `idempotency_keys`: Idempotency key storage

## Setup Instructions

### Prerequisites

- Node.js 20+
- Docker and Docker Compose (for database)
- yarn

### Installation

1. Clone the repository:

```bash
git clone <repository-url>
cd case-study
```

2. Install dependencies:

```bash
yarn install
```

3. Start PostgreSQL using Docker Compose:

```bash
docker-compose up -d
```

4. Create a `.env` file (or copy from `.env.example`):

```env
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=postgres
DB_DATABASE=ledger_wallet
NODE_ENV=development
PORT=3000
```

5. Run migrations:

```bash
yarn build
yarn typeorm migration:run
```

6. Start the application:

```bash
# Development
yarn start:dev

# Production
yarn build
yarn start:prod
```

The API will be available at `http://localhost:3000`
Swagger documentation: `http://localhost:3000/api`

## API Endpoints

### Users

- `POST /users` - Create a new user

### Wallets

- `GET /wallets/:userId/balance` - Get wallet balance for a user

### Transactions

- `POST /transactions/fund` - Fund a wallet
- `POST /transactions/transfer` - Transfer funds between wallets
- `GET /transactions?walletId=...` - Get transaction history

### Health

- `GET /health` - Health check endpoint

### Idempotency

All write operations support idempotency via the `Idempotency-Key` header:

- **`POST /transactions/fund`**: Idempotency key is **optional**
- **`POST /transactions/transfer`**: Idempotency key is **required**

Example for funding (optional idempotency key):

```bash
curl -X POST http://localhost:3000/transactions/fund \
  -H "Idempotency-Key: unique-key-123" \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "user-id",
    "amount": 10000,
    "externalReference": "ext-ref-001"
  }'
```

Example for transfer (required idempotency key):

```bash
curl -X POST http://localhost:3000/transactions/transfer \
  -H "Idempotency-Key: unique-key-456" \
  -H "Content-Type: application/json" \
  -d '{
    "senderUserId": "user-id-1",
    "receiverUserId": "user-id-2",
    "amount": 5000
  }'
```

Replaying the same request with the same key will return the cached response without creating duplicate entries.

## Concurrency & Consistency Guarantees

### Atomic Transfers

Transfers are implemented using database transactions with the following guarantees:

1. **Transaction Isolation**: `READ COMMITTED` isolation level (PostgreSQL default) ensures transactions see committed changes from other transactions
2. **Row-Level Locking**: Wallets are locked using `SELECT FOR UPDATE` to prevent concurrent modifications
3. **Balance Validation**: Balance is calculated within the transaction before creating debit entries
4. **Atomicity**: Both debit and credit entries are created atomically - either both succeed or both fail
5. **Idempotency**: Idempotency records are stored within the same transaction to ensure consistency

### What Happens with Concurrent Transfers?

If two transfers try to debit the same wallet simultaneously:

1. Both transactions start with `READ COMMITTED` isolation
2. Both attempt to lock the wallet using `SELECT FOR UPDATE`
3. The first transaction acquires the lock and proceeds
4. The second transaction waits for the lock to be released
5. When the second transaction acquires the lock, it sees the updated balance (due to row-level locking and READ COMMITTED isolation)
6. If the balance is insufficient, the second transaction fails with "Insufficient balance"
7. If the balance is sufficient, the second transaction proceeds

**Why This is Safe**:

- Database transactions ensure atomicity
- Row-level locks prevent race conditions
- Ordered locking prevents deadlocks
- Balance calculated within transaction sees consistent state
- PostgreSQL's ACID guarantees ensure data integrity

### Balance Calculation

Balances are **always computed** from ledger entries using:

```sql
SELECT SUM(CASE WHEN direction='credit' THEN amount ELSE -amount END)
FROM ledger_entries
WHERE wallet_id = ?
```

This ensures:

- No stale balance data
- Always accurate balance
- No need for balance reconciliation

## Testing

### Unit Tests

```bash
yarn test
```

### E2E Tests

```bash
yarn test:e2e
```

### Test Coverage

```bash
yarn test:cov
```

## Docker

### Development

```bash
docker-compose up -d  # Start PostgreSQL
```

### Production

Build and run the application:

```bash
docker build -t ledger-wallet .
docker run -p 3000:3000 --env-file .env ledger-wallet
```

## Project Structure

```
case-study/
├── src/
│   ├── common/          # Shared infrastructure
│   ├── database/        # Database configuration and migrations
│   ├── ledger/          # Ledger module
│   ├── user/           # User module
│   ├── idempotency/    # Idempotency module
│   ├── wallet/         # Wallet module
│   ├── transaction/    # Transaction module
│   ├── health/         # Health check module
│   ├── app.module.ts
│   └── main.ts
├── test/
│   ├── e2e/            # E2E tests
│   └── unit/            # Unit tests
├── docker-compose.yml
├── Dockerfile
└── README.md
```

## Key Design Decisions

1. **LedgerEntry as Single Source of Truth**: No separate Transaction entity. All transaction data stored in LedgerEntry.
2. **Idempotency at Request Level**: Idempotency keys stored in separate table, not on ledger entries.
3. **Balance Calculation**: Always computed, never cached.
4. **Transaction Grouping**: `transactionReference` field links related entries (funding uses externalReference, transfers use shared UUID).
5. **Integer Amounts**: All amounts stored as integers (cents/smallest unit).

## License

Private - Case Study
