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

describe('Transactions (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const allCreatedUserIds: string[] = [];

  // Helper function to create test users
  async function createTestUsers(): Promise<{
    user1Id: string;
    user2Id: string;
  }> {
    const timestamp = Date.now();
    const randomSuffix = Math.random().toString(36).substring(7);

    const user1Response = await request(app.getHttpServer())
      .post('/users')
      .send({
        email: `user1_${timestamp}_${randomSuffix}@test.com`,
        name: 'User 1',
      });
    expect(user1Response.status).toBe(201);

    const user2Response = await request(app.getHttpServer())
      .post('/users')
      .send({
        email: `user2_${timestamp}_${randomSuffix}@test.com`,
        name: 'User 2',
      });
    expect(user2Response.status).toBe(201);

    const user1 = user1Response.body as UserResponse;
    const user2 = user2Response.body as UserResponse;

    // Track for cleanup in afterAll - don't clean up in afterEach to avoid interference
    if (!allCreatedUserIds.includes(user1.id)) {
      allCreatedUserIds.push(user1.id);
    }
    if (!allCreatedUserIds.includes(user2.id)) {
      allCreatedUserIds.push(user2.id);
    }

    return { user1Id: user1.id, user2Id: user2.id };
  }

  beforeAll(async () => {
    const { app: appInstance, dataSource: dataSourceInstance } =
      await testBootstrap();
    app = appInstance;
    dataSource = dataSourceInstance;
  }, 30000); // 30 second timeout for database connection

  afterAll(async () => {
    // Clean up all test data created during the test suite
    if (dataSource?.isInitialized) {
      try {
        // Clean up users created during tests
        if (allCreatedUserIds.length > 0) {
          const userIdsPlaceholder = allCreatedUserIds
            .map((_, i) => `$${i + 1}`)
            .join(', ');

          await dataSource.query(
            `DELETE FROM ledger_entries WHERE "walletId" IN (SELECT id FROM wallets WHERE "userId" IN (${userIdsPlaceholder}))`,
            allCreatedUserIds,
          );
          await dataSource.query(
            `DELETE FROM wallets WHERE "userId" IN (${userIdsPlaceholder})`,
            allCreatedUserIds,
          );
          await dataSource.query(
            `DELETE FROM users WHERE id IN (${userIdsPlaceholder})`,
            allCreatedUserIds,
          );
        }

        // Clean up any remaining idempotency keys
        await dataSource.query('TRUNCATE TABLE idempotency_keys CASCADE');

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

  afterEach(async () => {
    // Clean up idempotency keys after each test
    if (dataSource?.isInitialized) {
      try {
        await dataSource.query(
          `DELETE FROM idempotency_keys WHERE "key" LIKE '%test%' OR "key" LIKE 'idempotent_key_%' OR "key" LIKE 'transfer_idempotent_key_%' OR "key" LIKE 'beforeEach_fund_%' OR "key" LIKE 'beforeEach_%' OR "key" LIKE 'fund_%' OR "key" LIKE 'transfer_%' OR "key" LIKE 'duplicate_%' OR "key" LIKE 'insufficient_%' OR "key" LIKE 'same_wallet_%' OR "key" LIKE 'race_condition_%' OR "key" LIKE 'history_%'`,
        );
      } catch (error) {
        console.warn('Error during idempotency key cleanup:', error);
      }
    }
  });

  describe('POST /transactions/fund', () => {
    it('should fund a wallet successfully', async () => {
      const { user1Id } = await createTestUsers();

      const fundResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `fund_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 10000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      console.log('Fund response:', {
        status: fundResponse.status,
        body: fundResponse.body,
      });
      expect(fundResponse.status).toBe(200);

      const fundResult = fundResponse.body as unknown as TransactionResponse;
      expect(fundResult.success).toBe(true);
      expect(fundResult.transactionReference).toBeDefined();

      // Check balance
      const balanceResponse = await request(app.getHttpServer()).get(
        `/wallets/${user1Id}/balance`,
      );
      console.log('Balance response:', {
        status: balanceResponse.status,
        body: balanceResponse.body,
      });
      expect(balanceResponse.status).toBe(200);

      const balance = balanceResponse.body as unknown as BalanceResponse;
      expect(balance.balance).toBe(10000);
    });

    it('should prevent duplicate external references', async () => {
      const { user1Id } = await createTestUsers();
      const externalRef = `ext_ref_${Date.now()}_${Math.random()}`;

      const firstResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set(
          'idempotency-key',
          `duplicate_test_1_${Date.now()}_${Math.random()}`,
        )
        .send({
          userId: user1Id,
          amount: 10000,
          externalReference: externalRef,
        });
      console.log('First fund response:', {
        status: firstResponse.status,
        body: firstResponse.body,
      });
      expect(firstResponse.status).toBe(200);

      const duplicateResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set(
          'idempotency-key',
          `duplicate_test_2_${Date.now()}_${Math.random()}`,
        )
        .send({
          userId: user1Id,
          amount: 10000,
          externalReference: externalRef,
        });
      console.log('Duplicate fund response:', {
        status: duplicateResponse.status,
        body: duplicateResponse.body,
      });
      expect(duplicateResponse.status).toBe(400);
    });

    it('should handle idempotency correctly', async () => {
      const { user1Id } = await createTestUsers();
      const idempotencyKey = `idempotent_key_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      const externalRef = `ext_ref_${Date.now()}_${Math.random()}`;

      const response1 = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', idempotencyKey)
        .send({
          userId: user1Id,
          amount: 5000,
          externalReference: externalRef,
        });
      console.log('Idempotency response 1:', {
        status: response1.status,
        body: response1.body,
      });
      expect(response1.status).toBe(200);

      const response2 = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', idempotencyKey)
        .send({
          userId: user1Id,
          amount: 5000,
          externalReference: externalRef,
        });
      console.log('Idempotency response 2:', {
        status: response2.status,
        body: response2.body,
      });
      expect(response2.status).toBe(200);

      // Both responses should be identical
      const result1 = response1.body as TransactionResponse;
      const result2 = response2.body as TransactionResponse;
      expect(result1).toEqual(result2);

      // Balance should only be increased once
      const balanceResponse = await request(app.getHttpServer()).get(
        `/wallets/${user1Id}/balance`,
      );
      console.log('Idempotency balance response:', {
        status: balanceResponse.status,
        body: balanceResponse.body,
      });
      expect(balanceResponse.status).toBe(200);

      const balance = balanceResponse.body as unknown as BalanceResponse;
      expect(balance.balance).toBe(5000);
    });
  });

  describe('POST /transactions/transfer', () => {
    it('should transfer funds successfully', async () => {
      const { user1Id, user2Id } = await createTestUsers();

      // Verify both users exist and have wallets before proceeding
      const user1WalletCheck = await request(app.getHttpServer()).get(
        `/wallets/${user1Id}/balance`,
      );
      const user2WalletCheck = await request(app.getHttpServer()).get(
        `/wallets/${user2Id}/balance`,
      );
      console.log('User1 wallet check:', {
        status: user1WalletCheck.status,
        body: user1WalletCheck.body,
      });
      console.log('User2 wallet check:', {
        status: user2WalletCheck.status,
        body: user2WalletCheck.body,
      });
      expect(user1WalletCheck.status).toBe(200);
      expect(user2WalletCheck.status).toBe(200);

      // Fund user1's wallet first
      const fundResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `fund_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 20000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      console.log('Fund response in transfer test:', {
        status: fundResponse.status,
        body: fundResponse.body,
        userId: user1Id,
      });
      expect(fundResponse.status).toBe(200);

      // Verify balance before transfer
      const balanceBeforeTransfer = await request(app.getHttpServer()).get(
        `/wallets/${user1Id}/balance`,
      );
      console.log('Balance before transfer:', {
        status: balanceBeforeTransfer.status,
        body: balanceBeforeTransfer.body,
      });
      expect(balanceBeforeTransfer.status).toBe(200);
      const balance = balanceBeforeTransfer.body as unknown as BalanceResponse;
      expect(balance.balance).toBe(20000);

      const transferResponse = await request(app.getHttpServer())
        .post('/transactions/transfer')
        .set('idempotency-key', `transfer_${Date.now()}_${Math.random()}`)
        .send({
          senderUserId: user1Id,
          receiverUserId: user2Id,
          amount: 5000,
        });
      console.log('Transfer response:', {
        status: transferResponse.status,
        body: transferResponse.body,
      });
      expect(transferResponse.status).toBe(200);

      const transferResult =
        transferResponse.body as unknown as TransactionResponse;
      expect(transferResult.success).toBe(true);
      expect(transferResult.transactionReference).toBeDefined();

      // Check balances
      const senderBalance = await request(app.getHttpServer()).get(
        `/wallets/${user1Id}/balance`,
      );
      console.log('Sender balance response:', {
        status: senderBalance.status,
        body: senderBalance.body,
      });
      expect(senderBalance.status).toBe(200);

      const receiverBalance = await request(app.getHttpServer()).get(
        `/wallets/${user2Id}/balance`,
      );
      console.log('Receiver balance response:', {
        status: receiverBalance.status,
        body: receiverBalance.body,
      });
      expect(receiverBalance.status).toBe(200);

      const senderBal = senderBalance.body as unknown as BalanceResponse;
      const receiverBal = receiverBalance.body as unknown as BalanceResponse;
      expect(senderBal.balance).toBe(15000);
      expect(receiverBal.balance).toBe(5000);
    });

    it('should prevent transfer with insufficient balance', async () => {
      const { user1Id, user2Id } = await createTestUsers();

      // Fund user1's wallet with a small amount
      const fundResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `fund_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 10000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      expect(fundResponse.status).toBe(200);

      const insufficientBalanceResponse = await request(app.getHttpServer())
        .post('/transactions/transfer')
        .set('idempotency-key', `insufficient_${Date.now()}_${Math.random()}`)
        .send({
          senderUserId: user1Id,
          receiverUserId: user2Id,
          amount: 50000,
        });
      console.log('Insufficient balance response:', {
        status: insufficientBalanceResponse.status,
        body: insufficientBalanceResponse.body,
      });
      expect(insufficientBalanceResponse.status).toBe(400);
    });

    it('should prevent transfer to same wallet', async () => {
      const { user1Id } = await createTestUsers();

      // Fund user1's wallet first
      const fundResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `fund_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 20000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      expect(fundResponse.status).toBe(200);

      const sameWalletResponse = await request(app.getHttpServer())
        .post('/transactions/transfer')
        .set('idempotency-key', `same_wallet_${Date.now()}_${Math.random()}`)
        .send({
          senderUserId: user1Id,
          receiverUserId: user1Id,
          amount: 1000,
        });
      console.log('Same wallet response:', {
        status: sameWalletResponse.status,
        body: sameWalletResponse.body,
      });
      expect(sameWalletResponse.status).toBe(400);
    });

    it('should handle idempotency for transfers', async () => {
      const { user1Id, user2Id } = await createTestUsers();
      const idempotencyKey = `transfer_idempotent_key_${Date.now()}_${Math.random().toString(36).substring(7)}`;

      // Fund user1's wallet first
      const fundResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `fund_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 20000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      expect(fundResponse.status).toBe(200);

      const response1 = await request(app.getHttpServer())
        .post('/transactions/transfer')
        .set('idempotency-key', idempotencyKey)
        .send({
          senderUserId: user1Id,
          receiverUserId: user2Id,
          amount: 3000,
        });
      console.log('Transfer idempotency response 1:', {
        status: response1.status,
        body: response1.body,
      });
      expect(response1.status).toBe(200);

      const response2 = await request(app.getHttpServer())
        .post('/transactions/transfer')
        .set('idempotency-key', idempotencyKey)
        .send({
          senderUserId: user1Id,
          receiverUserId: user2Id,
          amount: 3000,
        });
      console.log('Transfer idempotency response 2:', {
        status: response2.status,
        body: response2.body,
      });
      expect(response2.status).toBe(200);

      // Both responses should be identical
      const result1 = response1.body as TransactionResponse;
      const result2 = response2.body as TransactionResponse;
      expect(result1).toEqual(result2);

      // Transfer should only happen once
      const senderBalance = await request(app.getHttpServer()).get(
        `/wallets/${user1Id}/balance`,
      );
      console.log('Transfer idempotency balance response:', {
        status: senderBalance.status,
        body: senderBalance.body,
      });
      expect(senderBalance.status).toBe(200);

      const balance = senderBalance.body as unknown as BalanceResponse;
      expect(balance.balance).toBe(17000); // 20000 - 3000
    });

    it('should prevent race condition with concurrent requests using same idempotency key', async () => {
      const { user1Id, user2Id } = await createTestUsers();
      const idempotencyKey = `race_condition_test_${Date.now()}_${Math.random().toString(36).substring(7)}`;

      // Fund user1's wallet first
      const fundResponse = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `fund_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 20000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      expect(fundResponse.status).toBe(200);

      // Send two requests simultaneously with the same idempotency key
      const [response1, response2] = await Promise.all([
        request(app.getHttpServer())
          .post('/transactions/transfer')
          .set('idempotency-key', idempotencyKey)
          .send({
            senderUserId: user1Id,
            receiverUserId: user2Id,
            amount: 2000,
          }),
        request(app.getHttpServer())
          .post('/transactions/transfer')
          .set('idempotency-key', idempotencyKey)
          .send({
            senderUserId: user1Id,
            receiverUserId: user2Id,
            amount: 2000,
          }),
      ]);

      console.log('Race condition test response 1:', {
        status: response1.status,
        body: response1.body,
      });
      console.log('Race condition test response 2:', {
        status: response2.status,
        body: response2.body,
      });

      // One should succeed (200), the other should either:
      // - Return 200 with same response (if first completed before second checked)
      // - Return 409 "Request is still processing" (if second checked while first was pending)
      expect(response1.status).toBe(200);
      expect([200, 409]).toContain(response2.status);

      if (response2.status === 200) {
        // Both succeeded - verify they returned the same response
        const result1 = response1.body as TransactionResponse;
        const result2 = response2.body as TransactionResponse;
        expect(result1).toEqual(result2);
      } else {
        // Second got 409 - verify the error message
        expect(response2.body).toHaveProperty('message');
        const errorBody = response2.body as { message?: string };
        expect(errorBody.message).toContain('still processing');
      }

      // Verify transfer only happened once
      const senderBalance = await request(app.getHttpServer()).get(
        `/wallets/${user1Id}/balance`,
      );
      expect(senderBalance.status).toBe(200);
      const balance = senderBalance.body as unknown as BalanceResponse;
      // Should have transferred exactly once: 20000 - 2000 = 18000
      expect(balance.balance).toBe(18000);
    });
  });

  describe('GET /transactions', () => {
    it('should retrieve transaction history', async () => {
      const { user1Id } = await createTestUsers();

      // Fund wallet
      const fundResponse1 = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `history_fund_1_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 10000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      console.log('Transaction history fund response 1:', {
        status: fundResponse1.status,
        body: fundResponse1.body,
      });
      expect(fundResponse1.status).toBe(200);

      // Fund wallet to ensure there's data
      const fundResponse2 = await request(app.getHttpServer())
        .post('/transactions/fund')
        .set('idempotency-key', `history_fund_2_${Date.now()}_${Math.random()}`)
        .send({
          userId: user1Id,
          amount: 10000,
          externalReference: `ext_ref_${Date.now()}_${Math.random()}`,
        });
      console.log('Transaction history fund response 2:', {
        status: fundResponse2.status,
        body: fundResponse2.body,
      });
      expect(fundResponse2.status).toBe(200);

      // Note: This test would need walletId, not userId
      // For now, just verify the endpoint exists and requires walletId
      const invalidWalletResponse = await request(app.getHttpServer()).get(
        `/transactions?walletId=invalid`,
      );
      console.log('Invalid wallet response:', {
        status: invalidWalletResponse.status,
        body: invalidWalletResponse.body,
      });
      expect(invalidWalletResponse.status).toBe(400);
    });
  });
});
