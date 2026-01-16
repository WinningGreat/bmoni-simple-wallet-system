import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { testBootstrap } from '../helpers/test-bootstrap';

// Set NODE_ENV for tests
process.env.NODE_ENV = 'test';

// Suppress supertest type warnings - supertest types are correct but TypeScript can't always infer them
/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */

interface UserResponse {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

interface TransactionResponse {
  success: boolean;
  transactionReference: string;
}

interface BalanceResponse {
  userId: string;
  balance: number;
}

describe('Concurrency (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let user1Id: string;
  let user2Id: string;
  let createdUserIds: string[] = [];

  beforeAll(async () => {
    const { app: appInstance, dataSource: dataSourceInstance } =
      await testBootstrap();
    app = appInstance;
    dataSource = dataSourceInstance;
  }, 30000); // 30 second timeout for database connection

  afterAll(async () => {
    // Clean up only users created by this test suite
    if (dataSource?.isInitialized) {
      try {
        if (createdUserIds.length > 0) {
          const userIdsPlaceholder = createdUserIds
            .map((_, i) => `$${i + 1}`)
            .join(', ');

          await dataSource.query(
            `DELETE FROM ledger_entries WHERE "walletId" IN (SELECT id FROM wallets WHERE "userId" IN (${userIdsPlaceholder}))`,
            createdUserIds,
          );
          await dataSource.query(
            `DELETE FROM wallets WHERE "userId" IN (${userIdsPlaceholder})`,
            createdUserIds,
          );
          await dataSource.query(
            `DELETE FROM users WHERE id IN (${userIdsPlaceholder})`,
            createdUserIds,
          );
        }

        // Clean up idempotency keys from this test suite
        await dataSource.query(
          `DELETE FROM idempotency_keys WHERE "key" LIKE '%test%' OR "key" LIKE 'concurrency_%'`,
        );

        await dataSource.destroy();
      } catch (error) {
        console.warn('Error during cleanup:', error);
      }
    }
    if (app) {
      try {
        await app.close();
      } catch (error) {
        console.warn('Error closing app:', error);
      }
    }
  });

  beforeEach(async () => {
    // Use unique email addresses with timestamp and random suffix
    const timestamp = Date.now();
    const randomSuffix = Math.random().toString(36).substring(7);

    const user1Response = await request(app.getHttpServer())
      .post('/users')
      .send({
        email: `user1_${timestamp}_${randomSuffix}@test.com`,
        name: 'User 1',
      });
    console.log('Concurrency User1 creation response:', {
      status: user1Response.status,
      body: user1Response.body,
    });
    expect(user1Response.status).toBe(201);

    const user2Response = await request(app.getHttpServer())
      .post('/users')
      .send({
        email: `user2_${timestamp}_${randomSuffix}@test.com`,
        name: 'User 2',
      });
    console.log('Concurrency User2 creation response:', {
      status: user2Response.status,
      body: user2Response.body,
    });
    expect(user2Response.status).toBe(201);

    const user1 = user1Response.body as UserResponse;
    const user2 = user2Response.body as UserResponse;
    user1Id = user1.id;
    user2Id = user2.id;

    // Track created users for cleanup
    createdUserIds = [user1Id, user2Id];

    // Fund user1's wallet (wallet is automatically created when user is created)
    const fundResponse = await request(app.getHttpServer())
      .post('/transactions/fund')
      .set(
        'idempotency-key',
        `concurrency_beforeEach_${timestamp}_${randomSuffix}`,
      )
      .send({
        userId: user1Id,
        amount: 100000,
        externalReference: `ext_ref_${timestamp}_${randomSuffix}`,
      });
    console.log('Concurrency BeforeEach fund response:', {
      status: fundResponse.status,
      body: fundResponse.body,
    });
    expect(fundResponse.status).toBe(200);
  });

  afterEach(async () => {
    // Clean up test data after each test to ensure isolation
    if (dataSource?.isInitialized && createdUserIds.length > 0) {
      try {
        // Delete in reverse order to respect foreign key constraints
        // Use parameterized queries with proper syntax
        const userIdsPlaceholder = createdUserIds
          .map((_, i) => `$${i + 1}`)
          .join(', ');
        await dataSource.query(
          `DELETE FROM ledger_entries WHERE "walletId" IN (SELECT id FROM wallets WHERE "userId" IN (${userIdsPlaceholder}))`,
          createdUserIds,
        );
        await dataSource.query(
          `DELETE FROM wallets WHERE "userId" IN (${userIdsPlaceholder})`,
          createdUserIds,
        );
        await dataSource.query(
          `DELETE FROM idempotency_keys WHERE "key" LIKE '%test%'`,
        );
        await dataSource.query(
          `DELETE FROM users WHERE id IN (${userIdsPlaceholder})`,
          createdUserIds,
        );
        createdUserIds = [];
      } catch (error) {
        console.warn('Error during test cleanup:', error);
      }
    }
  });

  it('should handle concurrent transfers correctly', async () => {
    const transferAmount = 1000;
    const numberOfTransfers = 10;

    // Create multiple concurrent transfer requests with unique idempotency keys
    const baseTimestamp = Date.now();
    const transferPromises = Array.from({ length: numberOfTransfers }, (_, i) =>
      request(app.getHttpServer())
        .post('/transactions/transfer')
        .set(
          'idempotency-key',
          `concurrent_transfer_${baseTimestamp}_${i}_${Math.random().toString(36).substring(7)}`,
        )
        .send({
          senderUserId: user1Id,
          receiverUserId: user2Id,
          amount: transferAmount,
        }),
    );

    const results = await Promise.all(transferPromises);

    // Log all results
    console.log('Concurrent transfers results:', {
      total: results.length,
      success: results.filter((r) => r.status === 200).length,
      failed: results.filter((r) => r.status !== 200).length,
      results: results.map((r, i) => ({
        index: i,
        status: r.status,
        body: r.body,
      })),
    });

    // All should succeed
    results.forEach((result, index) => {
      console.log(`Concurrent transfer ${index} response:`, {
        status: result.status,
        body: result.body,
      });
      expect(result.status).toBe(200);
      const transactionResult = result.body as unknown as TransactionResponse;
      expect(transactionResult.success).toBe(true);
    });

    // Check final balances
    const senderBalance = await request(app.getHttpServer()).get(
      `/wallets/${user1Id}/balance`,
    );
    console.log('Concurrent transfers sender balance:', {
      status: senderBalance.status,
      body: senderBalance.body,
    });
    expect(senderBalance.status).toBe(200);

    const receiverBalance = await request(app.getHttpServer()).get(
      `/wallets/${user2Id}/balance`,
    );
    console.log('Concurrent transfers receiver balance:', {
      status: receiverBalance.status,
      body: receiverBalance.body,
    });
    expect(receiverBalance.status).toBe(200);

    const senderBal = senderBalance.body as unknown as BalanceResponse;
    const receiverBal = receiverBalance.body as unknown as BalanceResponse;

    // Sender should have: 100000 - (1000 * 10) = 90000
    expect(senderBal.balance).toBe(90000);

    // Receiver should have: 1000 * 10 = 10000
    expect(receiverBal.balance).toBe(10000);
  });

  it('should prevent double-spending with concurrent transfers', async () => {
    // Try to transfer more than available balance concurrently
    const transferAmount = 60000; // More than half of 100000
    const numberOfTransfers = 2; // Two concurrent transfers that would exceed balance
    const transfer1IdempotencyKey = `double_spend_0_${Math.random().toString(36).substring(7)}`;
    const transfer2IdempotencyKey = `double_spend_1_${Math.random().toString(36).substring(7)}`;

    const transferPromises = Array.from({ length: numberOfTransfers }, (_, i) =>
      request(app.getHttpServer())
        .post('/transactions/transfer')
        .set(
          'idempotency-key',
          [transfer1IdempotencyKey, transfer2IdempotencyKey][i],
        )
        .send({
          senderUserId: user1Id,
          receiverUserId: user2Id,
          amount: transferAmount,
        }),
    );

    const results = await Promise.all(transferPromises);

    // Log all results
    console.log('Double-spend prevention results:', {
      total: results.length,
      success: results.filter((r) => r.status === 200).length,
      failed: results.filter((r) => r.status !== 200).length,
      results: results.map((r, i) => ({
        index: i,
        status: r.status,
        body: r.body,
      })),
    });

    // At least one should fail with insufficient balance
    const successCount = results.filter((r) => r.status === 200).length;
    const failureCount = results.filter((r) => r.status === 400).length;

    console.log('Double-spend prevention summary:', {
      successCount,
      failureCount,
    });

    expect(successCount).toBe(1);
    expect(failureCount).toBe(1);

    // Final balance should be correct
    const senderBalance = await request(app.getHttpServer()).get(
      `/wallets/${user1Id}/balance`,
    );
    console.log('Double-spend prevention final balance:', {
      status: senderBalance.status,
      body: senderBalance.body,
    });
    expect(senderBalance.status).toBe(200);

    const balance = senderBalance.body as unknown as BalanceResponse;
    // Should have transferred exactly once: 100000 - 60000 = 40000
    expect(balance.balance).toBe(40000);
  });
});
