import type { MigrationInterface, QueryRunner } from 'typeorm';

export class StoreFloodOutputPaths1796022600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`
      ALTER TABLE ${schema}.flood_extents ALTER COLUMN resulting_image TYPE JSONB
      USING jsonb_build_object(
        'preview_img', CASE WHEN lower(right(resulting_image, 4)) = '.png' THEN resulting_image ELSE NULL END,
        'shapefile', NULL,
        'masktif', CASE WHEN lower(right(resulting_image, 4)) = '.tif'
          OR lower(right(resulting_image, 5)) = '.tiff' THEN resulting_image ELSE NULL END,
        'geojson', NULL,
        'legacy_path', resulting_image,
        'legacy_preview_url', preview_url
      )
    `);
    await queryRunner.query(`ALTER TABLE ${schema}.flood_extents DROP COLUMN preview_url`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const options = queryRunner.dataSource.options;
    if (options.type !== 'postgres') throw new Error('This migration requires PostgreSQL.');
    const schema = `"${(options.schema ?? 'public').replaceAll('"', '""')}"`;
    await queryRunner.query(`ALTER TABLE ${schema}.flood_extents ADD COLUMN preview_url TEXT`);
    await queryRunner.query(`
      UPDATE ${schema}.flood_extents SET preview_url =
        CASE WHEN resulting_image ? 'legacy_preview_url'
          THEN resulting_image ->> 'legacy_preview_url'
          ELSE results #>> '{files,preview}'
        END
    `);
    await queryRunner.query(`
      ALTER TABLE ${schema}.flood_extents ALTER COLUMN resulting_image TYPE TEXT
      USING COALESCE(resulting_image ->> 'legacy_path', resulting_image ->> 'preview_img',
        resulting_image ->> 'masktif', resulting_image ->> 'shapefile', resulting_image ->> 'geojson')
    `);
  }
}
