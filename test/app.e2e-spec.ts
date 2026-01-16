import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { testBootstrap } from './helpers/test-bootstrap';

// Set NODE_ENV for tests
process.env.NODE_ENV = 'test';

describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const { app: appInstance } = await testBootstrap();
    app = appInstance;
  }, 30000); // 30 second timeout for database connection

  afterAll(async () => {
    if (app) {
      try {
        await app.close();
      } catch (error) {
        console.warn('Error closing app:', error);
      }
    }
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer()).get('/health').expect(200);
  });
});
