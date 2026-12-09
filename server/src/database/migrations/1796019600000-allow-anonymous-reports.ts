import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowAnonymousReports1796019600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = (options.schema ?? 'public').replaceAll('"', '""');
    await queryRunner.query(`ALTER TABLE "${schema}".reports ALTER COLUMN user_id DROP NOT NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.connection.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = (options.schema ?? 'public').replaceAll('"', '""');
    await queryRunner.query(`ALTER TABLE "${schema}".reports ALTER COLUMN user_id SET NOT NULL`);
  }
}
