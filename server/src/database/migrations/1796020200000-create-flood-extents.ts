import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFloodExtents1796020200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      CREATE TABLE ${prefix}.flood_extents (
        id SERIAL PRIMARY KEY,
        public_id UUID NOT NULL DEFAULT gen_random_uuid() CONSTRAINT flood_extents_public_id_key UNIQUE,
        user_id INTEGER,
        name VARCHAR(200) NOT NULL,
        resulting_image VARCHAR(200) NOT NULL,
        spectral_indices VARCHAR(200) NOT NULL,
        geometry JSONB NOT NULL,
        results JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const prefix = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`DROP TABLE ${prefix}.flood_extents`);
  }
}
