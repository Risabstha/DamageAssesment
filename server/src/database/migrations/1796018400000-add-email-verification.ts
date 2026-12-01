import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEmailVerification1796018400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${prefix}.users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE ${prefix}.users ALTER COLUMN email_verified SET DEFAULT FALSE;
      CREATE TABLE ${prefix}.email_verification_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES ${prefix}.users(id) ON DELETE CASCADE,
        token_hash VARCHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX email_verification_tokens_user_id_idx ON ${prefix}.email_verification_tokens(user_id);
      CREATE INDEX email_verification_tokens_expires_at_idx ON ${prefix}.email_verification_tokens(expires_at);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      DROP TABLE ${prefix}.email_verification_tokens;
      ALTER TABLE ${prefix}.users DROP COLUMN email_verified;
    `);
  }
}
