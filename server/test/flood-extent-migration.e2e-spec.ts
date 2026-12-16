import { FloodExtentEntity } from '../src/database/entities/flood_extent.entity.js';
import { CreateFloodExtents1796020200000 } from '../src/database/migrations/1796020200000-create-flood-extents.js';
import { AllowLongFloodImagePaths1796020800000 } from '../src/database/migrations/1796020800000-allow-long-flood-image-paths.js';
import { AddFloodPreviewUrl1796021400000 } from '../src/database/migrations/1796021400000-add-flood-preview-url.js';
import { AddFloodInputSources1796022000000 } from '../src/database/migrations/1796022000000-add-flood-input-sources.js';
import { closeTestDatabase, createTestDatabase } from './postgres.js';

describe('flood extent migration', () => {
  it('creates the table with generated IDs and supports rollback', async () => {
    const database = await createTestDatabase([CreateFloodExtents1796020200000, AllowLongFloodImagePaths1796020800000, AddFloodPreviewUrl1796021400000, AddFloodInputSources1796022000000]);
    const runner = database.createQueryRunner();
    try {
      const repository = database.getRepository(FloodExtentEntity);
      const values = {
        user_id: null,
        name: 'Flood analysis',
        resulting_image: `${'long-path/'.repeat(25)}mask.tif`,
        spectral_indices: 'NDWI',
        geometry: { type: 'FeatureCollection', features: [] },
        results: { threshold: 0.2 },
      };
      const first = await repository.save({ ...values });
      const second = await repository.save({ ...values });
      expect(first.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(first.public_id).not.toBe(second.public_id);
      expect((await repository.findOneByOrFail({ id: first.id })).results).toEqual(values.results);
      expect((await repository.findOneByOrFail({ id: first.id })).resulting_image).toBe(values.resulting_image);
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
      const repository = database.getRepository(FloodExtentEntity);
      const values = {
        user_id: null, name: 'Flood', resulting_image: 'mask.tif', spectral_indices: 'NDWI',
        geometry: { type: 'FeatureCollection', features: [] },
      };
      const withPreview = await repository.save({ ...values, results: { files: { preview: '/api/flood-extent/results/example/preview.png' } } });
      const withoutPreview = await repository.save({ ...values, results: {} });
      const migration = new AddFloodPreviewUrl1796021400000();
      await migration.down(runner);
      await migration.up(runner);
      expect((await repository.findOneByOrFail({ id: withPreview.id })).preview_url)
        .toBe('/api/flood-extent/results/example/preview.png');
      expect((await repository.findOneByOrFail({ id: withoutPreview.id })).preview_url).toBeNull();
      const inputsMigration = new AddFloodInputSources1796022000000();
      await inputsMigration.down(runner);
      await inputsMigration.up(runner);
      expect((await repository.findOneByOrFail({ id: withPreview.id })).input_sources).toBeNull();
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });
});
