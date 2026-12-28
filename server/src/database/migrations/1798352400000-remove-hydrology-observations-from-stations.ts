import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveHydrologyObservationsFromStations1798352400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${schema}.dhm_hydrology_station
        DROP COLUMN IF EXISTS point_value,
        DROP COLUMN IF EXISTS point_observed_at,
        DROP COLUMN IF EXISTS fetched_at
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${schema}.dhm_hydrology_station
        ADD COLUMN point_value DOUBLE PRECISION,
        ADD COLUMN point_observed_at TEXT,
        ADD COLUMN fetched_at TIMESTAMPTZ
    `);
  }
}
