import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReportPublicId1796019000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${prefix}.reports
        ADD COLUMN public_id UUID NOT NULL DEFAULT gen_random_uuid(),
        ADD CONSTRAINT reports_public_id_key UNIQUE (public_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`ALTER TABLE ${prefix}.reports DROP COLUMN public_id`);
  }
}
