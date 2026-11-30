import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserPublicId1796017800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${prefix}.users
        ADD COLUMN public_id UUID NOT NULL DEFAULT gen_random_uuid(),
        ADD CONSTRAINT users_public_id_key UNIQUE (public_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`ALTER TABLE ${prefix}.users DROP COLUMN public_id`);
  }
}
