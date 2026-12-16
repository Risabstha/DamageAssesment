import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowLongFloodImagePaths1796020800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`ALTER TABLE ${prefix}.flood_extents ALTER COLUMN resulting_image TYPE TEXT`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`ALTER TABLE ${prefix}.flood_extents ALTER COLUMN resulting_image TYPE VARCHAR(200)`);
  }
}
