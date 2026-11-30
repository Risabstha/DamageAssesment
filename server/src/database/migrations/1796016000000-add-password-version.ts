import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPasswordVersion1796016000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${prefix}.users ADD COLUMN password_version SMALLINT NOT NULL DEFAULT 0
        CHECK (password_version IN (0, 1));
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      DO $passwords$
      BEGIN
        IF EXISTS (SELECT 1 FROM ${prefix}.users WHERE password_version = 1) THEN
          RAISE EXCEPTION 'Cannot revert password metadata while peppered passwords exist.';
        END IF;
      END;
      $passwords$;
      ALTER TABLE ${prefix}.users DROP COLUMN password_version;
    `);
  }
}
