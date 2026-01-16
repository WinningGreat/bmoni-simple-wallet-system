# Engineering Notes

## 1. Which part of the system was hardest to design, and why?

The most challenging part of the system was getting **atomic transfers** right.

The core difficulty was ensuring correctness under heavy concurrency. Multiple transfers can hit the same wallet at nearly the same time, and the system must guarantee that balances never go negative and funds are never double-spent. On top of that, balance calculations had to be accurate within the scope of a transaction, even while other operations were happening concurrently.

To address this, the implementation relies on:

- Database transactions with row-level locking (`SELECT … FOR UPDATE`)
- Calculating balances inside the transaction using raw SQL
- Explicit error handling and rollbacks to ensure consistency on failure

A large part of the challenge was understanding how TypeORM’s query builder interacts with raw SQL and how PostgreSQL locking behaves under concurrent load. Getting these pieces to work together correctly required careful testing and iteration.

Another particularly tricky area was **idempotency under concurrent requests**, especially the edge case where two requests arrive almost simultaneously with the same idempotency key but different payloads. Although rare, this scenario can cause serious issues if not handled properly.

The solution was intentionally database-driven:

- A unique constraint on the idempotency key ensures only one request can reserve a key
- The first request inserts a pending record with a hash of the request payload
- If another request attempts to use the same key, the insert fails atomically
- The system then compares payload hashes and rejects the request with a conflict error if they don’t match

By relying on PostgreSQL’s atomic inserts and unique constraints, rather than application-level locking, the system remains correct and performant even under extreme concurrency.

---

## 2. What is one decision you would revisit in a real production system?

In a production environment, I would revisit the decision to use a **single database instance for both reads and writes**.

For a case study, routing all queries to the primary PostgreSQL instance is acceptable. In a high-traffic production system, however, this quickly becomes a bottleneck. Read operations such as balance checks, wallet lookups, and transaction history queries end up competing with write-heavy operations like transfers and ledger inserts.

In a real system, I would introduce:

1. **Read replicas**  
   Route read-only queries to replicas to reduce load on the primary database and improve overall throughput. This allows the primary to focus on writes while scaling read capacity horizontally.

2. **Separate connection pools**  
   Configure independent pools for:
   - The primary database (writes and locking reads)
   - Read replicas (read-only traffic)

3. **Query routing logic**  
   Automatically route queries based on intent:
   - Writes and locking reads → primary
   - Simple reads → replicas  
     Balance queries could safely use replicas with an acceptable eventual consistency trade-off.

4. **A caching layer**  
   Use Redis to cache frequently accessed data such as wallet balances and metadata, with appropriate TTLs and invalidation on writes.

5. **Event driven archictecture**

6. **Monitioring, tracing and profiling**

---

## 3. If transaction volume increased 100×, what would break first?

I can imagine a number of things, the ones coming to my mind right now would be

1. **Database connection pool limits**  
   Without explicit configuration, the system would likely exhaust PostgreSQL’s default connection limits under high load. This would be the first and most immediate failure point.

2. **Balance calculation performance**  
   Calculating balances using `SUM()` over a rapidly growing ledger table would become increasingly expensive. Cached balance snapshots, with a lastSnapshottedTransactionId could work.

3. **Lock contention**  
   As concurrency increases, more transactions would block while waiting on wallet locks, leading to higher latency and reduced throughput. Queuing or event-driven processing would help resolve that, instead of responding to requests immediately, we take it in qeueue it, process it, fire out appropriate events and then we can expose some other endpoints for transaction status querying.

4. **Idempotency key growth**  
   The idempotency table would grow indefinitely without aggressive cleanup. A scheduled background job to purge expired keys would be required or better still offsetting it to redis where you have ttl setups that automatically clears it self

**First to fail:** the database connection pool, which would likely trigger cascading failures across the system.

---

## 4. What did you intentionally not build, and why?

Several features were intentionally left out to keep the focus on core ledger correctness:

1. **Authentication and authorization**  
   Not included because the case study is centered on ledger logic. In production, this would include JWT-based authentication and role-based access control.

2. **Explicit wallet creation**  
   Wallets are created implicitly to keep the API simple. In a real system, a dedicated wallet creation flow would likely be required for better lifecycle management.

3. **Transaction status tracking**  
   The ledger is append-only, and all entries represent completed operations. For systems involving external payments or retries, explicit transaction states would be necessary.

4. **Event-driven architecture**  
   No message queues or event publishing were implemented. In production, this would be important for notifications, integrations, and audit pipelines.

5. **Rate limiting**  
   Omitted for simplicity, but critical in production to prevent abuse and protect system stability.

6. **Metrics and monitoring**  
   Logging exists, but there is no full observability stack. In a real environment, metrics, alerts, and tracing would be essential.

The goal of the project was to prioritize **ledger correctness, atomicity, and idempotency**—the hardest and most critical parts of a financial system—while deliberately keeping the overall scope manageable.
