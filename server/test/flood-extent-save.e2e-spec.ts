import { mkdtempSync, rmSync, renameSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import AdmZip from 'adm-zip';
import { PNG } from 'pngjs';
import { FloodExtentEntity } from '../src/database/entities/flood_extent.entity.js';
import { CreateFloodExtents1796020200000 } from '../src/database/migrations/1796020200000-create-flood-extents.js';
import { AllowLongFloodImagePaths1796020800000 } from '../src/database/migrations/1796020800000-allow-long-flood-image-paths.js';
import { AddFloodPreviewUrl1796021400000 } from '../src/database/migrations/1796021400000-add-flood-preview-url.js';
import { AddFloodInputSources1796022000000 } from '../src/database/migrations/1796022000000-add-flood-input-sources.js';
import { StoreFloodOutputPaths1796022600000 } from '../src/database/migrations/1796022600000-store-flood-output-paths.js';
import { FloodExtentService } from '../src/flood_extent/flood_extent.service.js';
import { FloodExtentRepository } from '../src/flood_extent/flood_extent.repository.js';
import type { UploadedFields } from '../src/flood_extent/flood_extent.service.js';
import type { AnalyzeFloodDto } from '../src/flood_extent/dto/analyze-flood.dto.js';
import gdal from '../src/watershed/gdal.js';
import { closeTestDatabase, createTestDatabase } from './postgres.js';

describe('saved flood analysis', () => {
  it('saves the authenticated owner, output files, GeoJSON, and results', async () => {
    const database = await createTestDatabase([CreateFloodExtents1796020200000, AllowLongFloodImagePaths1796020800000, AddFloodPreviewUrl1796021400000, AddFloodInputSources1796022000000, StoreFloodOutputPaths1796022600000]);
    const root = mkdtempSync(join(tmpdir(), 'flood-save-test-'));
    vi.stubEnv('UPLOADS_PATH', root);
    vi.stubEnv('TMPDIR', root);
    vi.stubEnv('TEMP', root);
    vi.stubEnv('TMP', root);
    try {
      function raster(name: string, value: number, size = 4, resolution = 0.01, bands = 1): Express.Multer.File {
        const file = join(root, name);
        const ds = gdal.drivers.get('GTiff').create(file, size, size, bands, gdal.GDT_Float32);
        ds.geoTransform = [85, resolution, 0, 28, 0, -resolution];
        ds.srs = gdal.SpatialReference.fromEPSG(4326);
        ds.bands.get(1).pixels.write(0, 0, size, size, new Float32Array(size * size).fill(value));
        if (bands > 1) ds.bands.get(2).pixels.write(0, 0, size, size, new Float32Array(size * size).fill(1));
        ds.close();
        return {
          fieldname: name, originalname: name, encoding: '7bit', mimetype: 'image/tiff',
          size: 0, stream: Readable.from([]), destination: root, filename: name, path: file, buffer: Buffer.alloc(0),
        };
      }

      const repository = database.getRepository(FloodExtentEntity);
      const floodRepository = new FloodExtentRepository(repository);
      const service = new FloodExtentService(floodRepository);
      const analyze = (config: AnalyzeFloodDto, files: UploadedFields, userId: number) => {
        const { jobId, inputDir } = service.createUploadJob();
        for (const file of Object.values(files).flat()) {
          const target = join(inputDir, randomUUID());
          renameSync(file.path, target);
          file.path = target;
        }
        return service.analyze(config, files, userId, jobId);
      };
      const aoiPath = join(root, 'aoi.geojson');
      writeFileSync(aoiPath, JSON.stringify({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [[[85.01, 27.97], [85.03, 27.97], [85.03, 27.99], [85.01, 27.99], [85.01, 27.97]]] },
        }],
      }));
      const aoi: Express.Multer.File = {
        fieldname: 'aoi', originalname: 'aoi.geojson', encoding: '7bit', mimetype: 'application/geo+json',
        size: 0, stream: Readable.from([]), destination: root, filename: 'aoi.geojson', path: aoiPath, buffer: Buffer.alloc(0),
      };
      const result = await analyze(
        { index: 'NDWI', mode: 'bands', threshold: 0.1, minPixels: 1, name: 'Test flood' },
        { green: [raster('green.tif', 3)], nir: [raster('nir.tif', 1)], aoi: [aoi] },
        42,
      );
      const saved = await repository.findOneByOrFail({ public_id: result.jobId });
      const revision = result.files.preview.split('/').at(-2);
      if (!revision) throw new Error('Missing output revision');
      expect(saved.user_id).toBe(42);
      expect(saved.name).toBe('Test flood');
      expect(saved.spectral_indices).toBe('NDWI');
      expect(saved.resulting_image).toEqual({
        preview_img: join(root, result.jobId, revision, 'preview.png'),
        shapefile: join(root, result.jobId, revision, 'flood_extent.zip'),
        masktif: join(root, result.jobId, revision, 'flood_mask.tif'),
        geojson: join(root, result.jobId, revision, 'extent.geojson'),
      });
      for (const output of Object.values(saved.resulting_image)) {
        expect(typeof output === 'string' && existsSync(output)).toBe(true);
      }
      await expect(service.serveResult(result.jobId, 'preview.png', 42, revision)).resolves.toBe(saved.resulting_image.preview_img);
      await expect(service.serveResult(result.jobId, 'preview.png', 43, revision)).rejects.toThrow('Result not found');
      expect(saved.input_sources?.a.path).toBe(join(root, result.jobId, 'inputs', 'a.tif'));
      expect(saved.input_sources?.b.path).toBe(join(root, result.jobId, 'inputs', 'b.tif'));
      expect(saved.geometry).toMatchObject({ type: 'FeatureCollection' });
      expect(saved.results).toEqual(result);
      await expect(service.serveResult(result.jobId, 'flood_mask.tif', 42, revision)).resolves.toBe(join(root, result.jobId, revision, 'flood_mask.tif'));
      expect(result.polygons).toBe(1);
      const archive = new AdmZip(join(root, result.jobId, revision, 'flood_extent.zip'));
      expect(archive.getEntries().map((entry) => entry.entryName)).toEqual(expect.arrayContaining([
        'flood_extent.shp', 'flood_extent.shx', 'flood_extent.dbf', 'flood_extent.prj',
      ]));
      const previewPath = saved.resulting_image.preview_img;
      if (!previewPath) throw new Error('Missing preview path');
      const preview = PNG.sync.read(readFileSync(previewPath));
      expect(preview.width).toBe(180);
      expect(preview.height).toBe(154);
      const pixel = (png: PNG) => Array.from(png.data.subarray((54 * png.width + 40) * 4, (54 * png.width + 40) * 4 + 3));
      expect(pixel(preview)).toEqual([8, 81, 156]);
      await expect(service.recalculate(result.jobId, { threshold: 0.9, minPixels: 1 }, 43)).rejects.toThrow('Flood analysis not found');
      const updated = await service.recalculate(result.jobId, { threshold: 0.9, minPixels: 1 }, 42);
      expect(updated.jobId).toBe(result.jobId);
      expect(updated.polygons).toBe(0);
      const after = await repository.findOneByOrFail({ public_id: result.jobId });
      expect(after.results).toEqual(updated);
      expect(after.resulting_image).not.toEqual(saved.resulting_image);
      const updatedPreview = after.resulting_image.preview_img;
      if (!updatedPreview) throw new Error('Missing updated preview path');
      expect(pixel(PNG.sync.read(readFileSync(updatedPreview)))).not.toEqual([8, 81, 156]);
      expect(await repository.count()).toBe(1);
      const filtered = await service.recalculate(result.jobId, { threshold: 0.1, minPixels: 5 }, 42);
      expect(filtered.polygons).toBe(0);
      const restored = await service.recalculate(result.jobId, { threshold: 0.1, minPixels: 1 }, 42);
      expect(restored.polygons).toBe(1);
      const beforeFailure = await repository.findOneByOrFail({ public_id: result.jobId });
      const withLockedOwner = floodRepository.withLockedOwner.bind(floodRepository);
      vi.spyOn(floodRepository, 'withLockedOwner').mockImplementationOnce((jobId, userId, action) =>
        withLockedOwner(jobId, userId, (record) => action(record, async () => {
          throw new Error('Database unavailable');
        })));
      await expect(service.recalculate(result.jobId, { threshold: 0.9, minPixels: 1 }, 42))
        .rejects.toThrow('Database unavailable');
      const afterFailure = await repository.findOneByOrFail({ public_id: result.jobId });
      expect(afterFailure.resulting_image).toEqual(beforeFailure.resulting_image);
      const preservedPreview = afterFailure.resulting_image.preview_img;
      if (!preservedPreview) throw new Error('Missing preserved preview path');
      expect(readFileSync(preservedPreview).length).toBeGreaterThan(0);

      const unnamed = await analyze(
        { index: 'NDWI', mode: 'bands', threshold: 0.9, minPixels: 1 },
        { green: [raster('green2.tif', 3)], nir: [raster('nir2.tif', 1)] },
        42,
      );
      expect((await repository.findOneByOrFail({ public_id: unnamed.jobId })).name)
        .toBe(`NDWI flood analysis ${unnamed.jobId}`);
      expect(unnamed.polygons).toBe(0);

      const ndvi = await analyze(
        { index: 'NDVI', mode: 'bands', threshold: 0.6, minPixels: 1 },
        { red: [raster('red.tif', 1, 2, 0.02)], nir: [raster('nir4.tif', 3)] },
        42,
      );
      const ndviRevision = ndvi.files.maskTif.split('/').at(-2);
      if (!ndviRevision) throw new Error('Missing output revision');
      const ndviMask = gdal.open(await service.serveResult(ndvi.jobId, 'flood_mask.tif', 42, ndviRevision));
      try {
        expect(ndviMask.rasterSize).toMatchObject({ x: 2, y: 2 });
        expect(Array.from(ndviMask.bands.get(1).pixels.read(0, 0, 2, 2))).toEqual([1, 1, 1, 1]);
      } finally {
        ndviMask.close();
      }

      vi.spyOn(repository, 'save').mockImplementationOnce(async () => {
        throw new Error('Database unavailable');
      });
      await expect(analyze(
        { index: 'NDWI', mode: 'bands', threshold: 0.1, minPixels: 1 },
        { green: [raster('green3.tif', 3)], nir: [raster('nir3.tif', 1)] },
        42,
      )).rejects.toThrow('Database unavailable');
      expect(await repository.count()).toBe(3);

      const stackFile = raster('stack.tif', 3, 4, 0.01, 2);
      const stackResult = await analyze(
        { index: 'NDWI', mode: 'stack', bandMap: { green: 1, nir: 2 }, threshold: 0.1, minPixels: 1 },
        { stack: [stackFile] }, 42,
      );
      const stackSaved = await repository.findOneByOrFail({ public_id: stackResult.jobId });
      expect(stackSaved.input_sources?.a.path).toBe(stackSaved.input_sources?.b.path);
      expect(stackSaved.input_sources?.b.band).toBe(2);
      const stackUpdate = await service.recalculate(stackResult.jobId, { threshold: 0.9, minPixels: 1 }, 42);
      expect(stackUpdate.polygons).toBe(0);
    } finally {
      vi.unstubAllEnvs();
      await closeTestDatabase(database);
      rmSync(root, { recursive: true, force: true });
    }
  });
});
