import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFloodPreviewUrl1796021400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`ALTER TABLE ${prefix}.flood_extents ADD COLUMN preview_url TEXT`);
    await queryRunner.query(`
      UPDATE ${prefix}.flood_extents
      SET preview_url = results #>> '{files,preview}'
      WHERE jsonb_typeof(results #> '{files,preview}') = 'string'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`ALTER TABLE ${prefix}.flood_extents DROP COLUMN preview_url`);
  }
}
