import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { User } from '../user/entities/user.entity';
import { Wallet } from '../wallet/entities/wallet.entity';
import { LedgerEntry } from '../ledger/entities/ledger-entry.entity';
import { IdempotencyKey } from '../idempotency/entities/idempotency-key.entity';
import { InitialSchema1700000000000 } from './migrations/1700000000000-InitialSchema';
import { AddIdempotencyStatus1700000001000 } from './migrations/1700000001000-AddIdempotencyStatus';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get('DB_HOST', 'localhost'),
        port: configService.get('DB_PORT', 5432),
        username: configService.get('DB_USERNAME', 'postgres'),
        password: configService.get('DB_PASSWORD', 'postgres'),
        database: configService.get('DB_DATABASE', 'ledger_wallet'),
        entities: [User, Wallet, LedgerEntry, IdempotencyKey],
        synchronize: false, // Always use migrations, never synchronize
        migrations:
          process.env.NODE_ENV === 'test'
            ? [InitialSchema1700000000000, AddIdempotencyStatus1700000001000] // Use migration classes directly in tests
            : ['dist/database/migrations/*.js'], // Use compiled JS files in production
        migrationsRun: false, // Run migrations manually in tests
        logging: configService.get('NODE_ENV') === 'development',
      }),
      inject: [ConfigService],
    }),
  ],
})
export class DatabaseModule {}
