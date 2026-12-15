import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatedAndUpdatedTimestamp1680000000000 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Reports: Change created_at type and add updated_at
    await queryRunner.query(`
      ALTER TABLE reports
      ALTER COLUMN created_at TYPE TIMESTAMPTZ
      USING created_at AT TIME ZONE 'UTC',
      ADD COLUMN updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
    `);

    // Users: Add both timestamp columns
    await queryRunner.query(`
      ALTER TABLE users
      ADD COLUMN created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      ADD COLUMN updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reports: Restore created_at type and remove updated_at
    await queryRunner.query(`
      ALTER TABLE reports
      ALTER COLUMN created_at TYPE TIMESTAMP
      USING created_at AT TIME ZONE 'UTC',
      DROP COLUMN updated_at;
    `);

    // Users: Remove both columns
    await queryRunner.query(`
      ALTER TABLE users
      DROP COLUMN created_at,
      DROP COLUMN updated_at;
    `);
  }
}