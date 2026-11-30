import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveUsernameUniqueness1796016600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${prefix}.users DROP CONSTRAINT users_username_key;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      DO $usernames$
      BEGIN
        IF EXISTS (SELECT 1 FROM ${prefix}.users GROUP BY username HAVING count(*) > 1) THEN
          RAISE EXCEPTION 'Cannot restore username uniqueness while duplicate usernames exist.';
        END IF;
      END;
      $usernames$;
      ALTER TABLE ${prefix}.users ADD CONSTRAINT users_username_key UNIQUE (username);
    `);
  }
}
