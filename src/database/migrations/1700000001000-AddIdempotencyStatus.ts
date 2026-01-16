import {
  MigrationInterface,
  QueryRunner,
  TableColumn,
  TableIndex,
} from 'typeorm';

export class AddIdempotencyStatus1700000001000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('idempotency_keys');
    const hasStatusColumn = table?.columns.some((col) => col.name === 'status');

    if (!hasStatusColumn) {
      await queryRunner.addColumn(
        'idempotency_keys',
        new TableColumn({
          name: 'status',
          type: 'varchar',
          length: '20',
          default: "'pending'",
          isNullable: false,
        }),
      );
    }

    const responseColumn = table?.findColumnByName('response');
    if (responseColumn && !responseColumn.isNullable) {
      await queryRunner.changeColumn(
        'idempotency_keys',
        'response',
        new TableColumn({
          name: 'response',
          type: 'jsonb',
          isNullable: true,
        }),
      );
    }

    const hasStatusIndex = table?.indices.some(
      (idx) => idx.name === 'idx_idempotency_keys_status',
    );
    if (!hasStatusIndex) {
      await queryRunner.createIndex(
        'idempotency_keys',
        new TableIndex({
          name: 'idx_idempotency_keys_status',
          columnNames: ['status'],
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropIndex(
      'idempotency_keys',
      'idx_idempotency_keys_status',
    );

    await queryRunner.changeColumn(
      'idempotency_keys',
      'response',
      new TableColumn({
        name: 'response',
        type: 'jsonb',
        isNullable: false,
      }),
    );

    await queryRunner.dropColumn('idempotency_keys', 'status');
  }
}
