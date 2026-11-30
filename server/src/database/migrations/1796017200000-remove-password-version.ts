import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemovePasswordVersion1796017200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      DO $passwords$
      BEGIN
        IF EXISTS (SELECT 1 FROM ${prefix}.users WHERE password_version <> 1) THEN
          RAISE EXCEPTION 'Reset unpeppered passwords before removing password metadata.';
        END IF;
      END;
      $passwords$;
      ALTER TABLE ${prefix}.users DROP COLUMN password_version;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${prefix}.users ADD COLUMN password_version SMALLINT NOT NULL DEFAULT 1
        CHECK (password_version IN (0, 1));
    `);
  }
}
