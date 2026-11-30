import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAccountsAndReports1796011200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres')
      throw new Error('This migration requires PostgreSQL.');
    const schema = options.schema ?? 'public';
    const prefix = `"${schema.replaceAll('"', '""')}"`;
    await queryRunner.query(`
      CREATE TABLE ${prefix}.users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(64) NOT NULL CONSTRAINT users_username_key UNIQUE,
        email VARCHAR(254) NOT NULL CONSTRAINT users_email_key UNIQUE,
        salt VARCHAR(32) NOT NULL,
        password_hash VARCHAR(128) NOT NULL,
        role VARCHAR(5) NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))
      );
      CREATE TABLE ${prefix}.sessions (
        token_hash VARCHAR(64) PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES ${prefix}.users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX sessions_expires_at_idx ON ${prefix}.sessions(expires_at);
      CREATE INDEX sessions_user_id_idx ON ${prefix}.sessions(user_id);
      CREATE TABLE ${prefix}.reports (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES ${prefix}.users(id) ON DELETE CASCADE,
        name VARCHAR(200) NOT NULL,
        geometry JSONB NOT NULL,
        results JSONB NOT NULL,
        area_km2 DOUBLE PRECISION NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX reports_user_id_id_idx ON ${prefix}.reports(user_id, id DESC);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres')
      throw new Error('This migration requires PostgreSQL.');
    const schema = options.schema ?? 'public';
    const prefix = `"${schema.replaceAll('"', '""')}"`;
    await queryRunner.query(`
      DROP TABLE ${prefix}.reports;
      DROP TABLE ${prefix}.sessions;
      DROP TABLE ${prefix}.users;
    `);
  }
}
