import type { MigrationInterface, QueryRunner } from 'typeorm';

export class addElevationToHydrologyStations1798352400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${schema}.dhm_hydrology_station
        ADD COLUMN IF NOT EXISTS elevation DOUBLE PRECISION
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${schema}.dhm_hydrology_station
        DROP COLUMN IF EXISTS elevation
    `);
  }
}
