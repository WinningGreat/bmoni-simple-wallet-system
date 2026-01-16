import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { bootstrap } from '../../src/main';

export interface TestBootstrapResult {
  app: INestApplication;
  dataSource: DataSource;
  moduleFixture: TestingModule;
}

/**
 * Helper function to bootstrap the application for E2E tests.
 * This ensures tests use the same configuration (ValidationPipe, filters, etc.)
 * as the production application.
 *
 * @param port - Optional port number (defaults to test port)
 * @returns Object containing app instance, DataSource, and TestingModule
 * @throws Error if database connection fails or app initialization fails
 */
export async function testBootstrap(
  port?: number,
): Promise<TestBootstrapResult> {
  // Set NODE_ENV to test if not already set
  if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'test';
  }

  try {
    // Create testing module
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // Create NestApplication instance
    const app = moduleFixture.createNestApplication();

    // Get DataSource before initializing app
    const dataSource = moduleFixture.get<DataSource>(DataSource);

    // Call the shared bootstrap function with the app instance
    await bootstrap(app, port);

    // Initialize the app (bootstrap doesn't call init if app is provided)
    await app.init();

    // Wait for database connection to be established
    if (!dataSource.isInitialized) {
      // Wait a bit for connection to establish
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    // Run migrations after app initialization
    if (dataSource.isInitialized) {
      try {
        await dataSource.runMigrations();
      } catch (error) {
        // Migration might already be run, ignore common "already exists" errors
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        const shouldIgnore =
          errorMessage.includes('already exists') ||
          errorMessage.includes('duplicate key') ||
          errorMessage.includes('duplicate constraint') ||
          errorMessage.includes('pg_class_relname_nsp_index'); // PostgreSQL internal constraint

        if (!shouldIgnore) {
          console.warn('Migration warning:', errorMessage);
        }
      }
    } else {
      throw new Error(
        'Database connection failed. Make sure PostgreSQL is running and the database exists. Run: docker-compose up -d',
      );
    }

    return {
      app,
      dataSource,
      moduleFixture,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to bootstrap test application: ${errorMessage}. Make sure PostgreSQL is running: docker-compose up -d`,
    );
  }
}
