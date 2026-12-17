import { FloodExtentEntity } from '../src/database/entities/flood_extent.entity.js';
import { CreateFloodExtents1796020200000 } from '../src/database/migrations/1796020200000-create-flood-extents.js';
import { AllowLongFloodImagePaths1796020800000 } from '../src/database/migrations/1796020800000-allow-long-flood-image-paths.js';
import { AddFloodPreviewUrl1796021400000 } from '../src/database/migrations/1796021400000-add-flood-preview-url.js';
import { AddFloodInputSources1796022000000 } from '../src/database/migrations/1796022000000-add-flood-input-sources.js';
import { StoreFloodOutputPaths1796022600000 } from '../src/database/migrations/1796022600000-store-flood-output-paths.js';
import { closeTestDatabase, createTestDatabase } from './postgres.js';

describe('flood extent migration', () => {
  it('creates the table with generated IDs and supports rollback', async () => {
    const database = await createTestDatabase([CreateFloodExtents1796020200000, AllowLongFloodImagePaths1796020800000, AddFloodPreviewUrl1796021400000, AddFloodInputSources1796022000000, StoreFloodOutputPaths1796022600000]);
    const runner = database.createQueryRunner();
    try {
      const repository = database.getRepository(FloodExtentEntity);
      const values = {
        user_id: null,
        name: 'Flood analysis',
        resulting_image: { preview_img: null, shapefile: null, masktif: `${'long-path/'.repeat(25)}mask.tif`, geojson: null },
        spectral_indices: 'NDWI',
        geometry: { type: 'FeatureCollection', features: [] },
        results: { threshold: 0.2 },
      };
      const first = await repository.save({ ...values });
      const second = await repository.save({ ...values });
      expect(first.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(first.public_id).not.toBe(second.public_id);
      expect((await repository.findOneByOrFail({ id: first.id })).results).toEqual(values.results);
      expect((await repository.findOneByOrFail({ id: first.id })).resulting_image).toEqual(values.resulting_image);
      await expect(repository.update(second.id, { public_id: first.public_id }))
        .rejects.toMatchObject({ driverError: { code: '23505' } });

      const migration = new CreateFloodExtents1796020200000();
      await migration.down(runner);
      expect(await runner.hasTable('flood_extents')).toBe(false);
      await migration.up(runner);
      expect(await runner.hasTable('flood_extents')).toBe(true);
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });

  it('backfills preview links and preserves rows without one', async () => {
    const database = await createTestDatabase([CreateFloodExtents1796020200000, AllowLongFloodImagePaths1796020800000, AddFloodPreviewUrl1796021400000, AddFloodInputSources1796022000000]);
    const runner = database.createQueryRunner();
    try {
      if (database.options.type !== 'postgres') throw new Error('Expected PostgreSQL');
      const table = `"${database.options.schema}".flood_extents`;
      await database.query(`INSERT INTO ${table} (name, resulting_image, spectral_indices, geometry, results)
        VALUES ('Flood', 'mask.tif', 'NDWI', '{}', $1::jsonb), ('Flood', 'mask.tif', 'NDWI', '{}', '{}')`,
      [JSON.stringify({ files: { preview: '/api/flood-extent/results/example/preview.png' } })]);
      const migration = new AddFloodPreviewUrl1796021400000();
      await migration.down(runner);
      await migration.up(runner);
      const rows: Array<{ preview_url: string | null }> = await database.query(`SELECT preview_url FROM ${table} ORDER BY id`);
      expect(rows.map(row => row.preview_url)).toEqual(['/api/flood-extent/results/example/preview.png', null]);
      const inputsMigration = new AddFloodInputSources1796022000000();
      await inputsMigration.down(runner);
      await inputsMigration.up(runner);
      const inputs: Array<{ input_sources: unknown }> = await database.query(`SELECT input_sources FROM ${table} ORDER BY id`);
      expect(inputs[0].input_sources).toBeNull();
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });

  it('preserves legacy output paths and preview URLs through migration and rollback', async () => {
    const database = await createTestDatabase([CreateFloodExtents1796020200000, AllowLongFloodImagePaths1796020800000, AddFloodPreviewUrl1796021400000, AddFloodInputSources1796022000000]);
    const runner = database.createQueryRunner();
    try {
      if (database.options.type !== 'postgres') throw new Error('Expected PostgreSQL');
      const table = `"${database.options.schema}".flood_extents`;
      const paths = ['C:\\old\\preview.png', '/old/flood_mask.tif', '/old/unknown.data'];
      for (const [i, file] of paths.entries()) {
        await database.query(`INSERT INTO ${table} (name, resulting_image, preview_url, spectral_indices, geometry, results)
          VALUES ('Flood', $1, $2, 'NDWI', '{}', $3::jsonb)`,
        [file, i === 0 ? '/old-preview-url' : null, JSON.stringify({ files: { preview: '/different-url' } })]);
      }
      const migration = new StoreFloodOutputPaths1796022600000();
      await migration.up(runner);
      const migrated: Array<{ resulting_image: {
        preview_img: string | null; shapefile: string | null; masktif: string | null;
        geojson: string | null; legacy_path: string; legacy_preview_url: string | null;
      } }> = await database.query(`SELECT resulting_image FROM ${table} ORDER BY id`);
      expect(migrated.map(row => row.resulting_image.legacy_path)).toEqual(paths);
      expect(migrated[0].resulting_image).toEqual({
        preview_img: paths[0], shapefile: null, masktif: null, geojson: null,
        legacy_path: paths[0], legacy_preview_url: '/old-preview-url',
      });
      expect(migrated[1].resulting_image.masktif).toBe(paths[1]);
      expect(migrated[2].resulting_image.preview_img).toBeNull();
      expect((await runner.getTable('flood_extents'))?.findColumnByName('preview_url')).toBeUndefined();
      await database.query(`INSERT INTO ${table} (name, resulting_image, spectral_indices, geometry, results)
        VALUES ('New', $1::jsonb, 'NDWI', '{}', $2::jsonb)`, [
        JSON.stringify({ preview_img: '/new/preview.png', shapefile: '/new/extent.zip', masktif: '/new/mask.tif', geojson: '/new/extent.geojson' }),
        JSON.stringify({ files: { preview: '/new-preview-url' } }),
      ]);
      await migration.down(runner);
      const restored: Array<{ resulting_image: string; preview_url: string | null }> =
        await database.query(`SELECT resulting_image, preview_url FROM ${table} ORDER BY id`);
      expect(restored.map(row => row.resulting_image)).toEqual([...paths, '/new/preview.png']);
      expect(restored.map(row => row.preview_url)).toEqual(['/old-preview-url', null, null, '/new-preview-url']);
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });
});
