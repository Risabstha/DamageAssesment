import { Test, TestingModule } from '@nestjs/testing';
import { mkdtempSync, rmSync, rmdirSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FloodExtentEntity } from '../database/entities/flood_extent.entity.js';
import gdal from '../watershed/gdal.js';
import { FloodExtentService } from './flood_extent.service.js';
import { FloodExtentRepository } from './flood_extent.repository.js';
import { otsuThreshold, removeSmallFloodPatches } from './flood_extent.math.js';

describe('FloodExtentService', () => {
  let service: FloodExtentService;
  const repository = { save: vi.fn(), findOneBy: vi.fn() };

  async function createService() {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FloodExtentService,
        FloodExtentRepository,
        { provide: getRepositoryToken(FloodExtentEntity), useValue: repository },
      ],
    }).compile();
    return module.get<FloodExtentService>(FloodExtentService);
  }

  beforeEach(async () => {
    service = await createService();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('serves flood results from the configured absolute upload directory', async () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-uploads-'));
    const jobId = 'c93ea9b1-a319-4040-9817-5e86144c30a0';
    const jobDir = join(root, jobId);
    const image = join(jobDir, 'flood_mask.tif');
    try {
      vi.stubEnv('UPLOADS_PATH', root);
      mkdirSync(jobDir);
      writeFileSync(image, 'test image');
      const configuredService = await createService();
      repository.findOneBy.mockResolvedValueOnce({ id: 1 });
      await expect(configuredService.serveResult(jobId, 'flood_mask.tif', 42)).resolves.toBe(image);
      expect(repository.findOneBy).toHaveBeenLastCalledWith({ public_id: jobId, user_id: 42 });
      repository.findOneBy.mockResolvedValueOnce(null);
      await expect(configuredService.serveResult(jobId, 'flood_mask.tif', 43)).rejects.toThrow('Result not found');
      await expect(configuredService.serveResult('..', 'flood_mask.tif', 42)).rejects.toThrow('Result not found');
      await expect(configuredService.serveResult(jobId, 'a.tif', 42, 'c93ea9b1-a319-4040-9817-5e86144c30a0')).rejects.toThrow('Result not found');
      await expect(configuredService.serveResult(jobId, 'flood_mask.tif', 42, 'inputs')).rejects.toThrow('Result not found');
    } finally {
      vi.unstubAllEnvs();
      rmSync(image, { force: true });
      rmdirSync(jobDir);
      rmdirSync(root);
    }
  });

  it('rejects a relative upload directory', async () => {
    vi.stubEnv('UPLOADS_PATH', 'relative-uploads');
    try {
      await expect(createService()).rejects.toThrow('UPLOADS_PATH must be an absolute path');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('creates a raster mask using the GDAL runtime', () => {
    const mask = service['buildMask'](
      new Float32Array([0.5, -0.5]),
      new Uint8Array([1, 1]),
      'NDWI',
      0,
      {
        width: 2,
        height: 1,
        geoTransform: [0, 1, 0, 1, 0, -1],
        srs: gdal.SpatialReference.fromEPSG(4326),
      },
      0,
    );
    try {
      expect(Array.from(mask.bands.get(1).pixels.read(0, 0, 2, 1))).toEqual([
        1, 0,
      ]);
    } finally {
      mask.close();
    }
  });

  it('removes only small four-connected water patches without filling dry holes', () => {
    const diagonal = new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0, 0]);
    removeSmallFloodPatches(diagonal, 3, 2);
    expect(Array.from(diagonal)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const hole = new Uint8Array([1, 1, 1, 1, 0, 1, 1, 1, 1]);
    removeSmallFloodPatches(hole, 3, 2);
    expect(Array.from(hole)).toEqual([1, 1, 1, 1, 0, 1, 1, 1, 1]);
    const mixed = new Uint8Array([1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 1, 0]);
    removeSmallFloodPatches(mixed, 4, 2);
    expect(Array.from(mixed)).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0]);
  });

  it('visits retained flood patches in linear time', () => {
    const width = 32;
    const pixels = new Uint8Array(width * width).fill(1);
    let reads = 0;
    const tracked = new Proxy(pixels, {
      get(target, property) {
        if (typeof property === 'string' && /^\d+$/.test(property)) reads++;
        return Reflect.get(target, property, target);
      },
    });
    removeSmallFloodPatches(tracked, width, 2);
    expect(pixels.every(value => value === 1)).toBe(true);
    expect(reads).toBeLessThan(pixels.length * 12);
  });

  it('samples every seventh valid pixel for Otsu and rejects an empty sample', () => {
    const values = new Float32Array([NaN, ...Array(7).fill(0.2), NaN, 0.8]);
    const valid = Uint8Array.from(values, (value) => Number.isFinite(value) ? 1 : 0);
    expect(otsuThreshold(values, valid)).toBeCloseTo(0.201171875, 6);
    expect(otsuThreshold(new Float32Array([0.3]), new Uint8Array([1]))).toBeCloseTo(0.3);
    expect(() => otsuThreshold(new Float32Array([NaN]), new Uint8Array([0]))).toThrow('No valid pixels');
  });

  it('aligns a second band with bilinear resampling on the reference grid', () => {
    const source = gdal.open('alignment-test', 'w', 'MEM', 2, 2, 1, gdal.GDT_Float32);
    const srs = gdal.SpatialReference.fromEPSG(4326);
    source.srs = srs;
    source.geoTransform = [85, 0.02, 0, 28, 0, -0.02];
    source.bands.get(1).pixels.write(0, 0, 2, 2, new Float32Array([1, 3, 5, 7]));
    try {
      const actual = service['readAligned'](source, 1, {
        width: 4, height: 4, geoTransform: [85, 0.01, 0, 28, 0, -0.01], srs,
      });
      const expected = [1, 1.5, 2.5, 3, 2, 2.5, 3.5, 4, 4, 4.5, 5.5, 6, 5, 5.5, 6.5, 7];
      actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 5));
    } finally {
      source.close();
    }
  });

  it('crops AOIs to full source pixel windows and masks excluded edge pixels', () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-crop-'));
    const file = join(root, 'aoi.geojson');
    const ds = gdal.open('crop-test', 'w', 'MEM', 4, 4, 2, gdal.GDT_Float32);
    ds.srs = gdal.SpatialReference.fromEPSG(4326);
    ds.geoTransform = [85, 0.02, 0, 28, 0, -0.02];
    ds.bands.get(2).pixels.write(0, 0, 4, 4, new Float32Array([
      2, 3, 4, 5, 6, 7, 8, 2, 3, 4, 5, 6, 7, 8, 2, 3,
    ]));
    writeFileSync(file, JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature', properties: {},
        geometry: { type: 'Polygon', coordinates: [[[85.01, 27.93], [85.07, 27.93], [85.07, 27.99], [85.01, 27.99], [85.01, 27.93]]] },
      }],
    }));
    try {
      const cropped = service['prepareGrid'](ds, 2, file);
      try {
        expect(cropped.rasterSize).toEqual({ x: 4, y: 4 });
        expect(Array.from(cropped.bands.get(1).pixels.read(0, 0, 4, 4))).toEqual([
          0, 3, 4, 5, 0, 7, 8, 2, 0, 4, 5, 6, 0, 8, 2, 3,
        ]);
      } finally {
        cropped.close();
      }
    } finally {
      ds.close();
      rmSync(file, { force: true });
      rmdirSync(root);
    }
  });

  it('checks AOIs against the actual rotated raster footprint', () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-aoi-'));
    const file = join(root, 'aoi.geojson');
    const ds = gdal.open('aoi-test', 'w', 'MEM', 4, 4, 1, gdal.GDT_Byte);
    ds.srs = gdal.SpatialReference.fromEPSG(4326);
    ds.geoTransform = [0, 1, 1, 0, 1, -1];
    const writeAoi = (ring: number[][]) => writeFileSync(file, JSON.stringify({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }],
    }));
    try {
      writeAoi([[3.5, -0.5], [4.5, -0.5], [4.5, 0.5], [3.5, 0.5], [3.5, -0.5]]);
      expect(() => service['assertAoiInside'](file, ds)).not.toThrow();
      writeAoi([[0.5, 2], [1, 2], [1, 2.5], [0.5, 2.5], [0.5, 2]]);
      expect(() => service['assertAoiInside'](file, ds)).toThrow('AOI must be fully inside');
    } finally {
      ds.close();
      rmSync(file, { force: true });
      rmdirSync(root);
    }
  });

  it('polygonizes in the native grid before exporting projected areas and WGS84 geometry', () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-vectors-'));
    const ds = gdal.open('polygon-test', 'w', 'MEM', 3, 3, 1, gdal.GDT_Byte);
    ds.srs = gdal.SpatialReference.fromEPSG(32645);
    ds.geoTransform = [300000, 30, 0, 3200000, 0, -30];
    ds.bands.get(1).pixels.write(0, 0, 3, 3, new Uint8Array([1, 1, 1, 1, 0, 1, 1, 1, 1]));
    try {
      expect(service['polygonize'](
        ds,
        join(root, 'flood_extent.shp'),
        join(root, 'extent.geojson'),
        join(root, 'flood_extent.zip'),
      )).toBe(1);
      const output: { features: Array<{ properties: { flood: number; area_ha: number }; geometry: { coordinates: number[][][] } }> } =
        JSON.parse(readFileSync(join(root, 'extent.geojson'), 'utf8'));
      expect(output.features[0].properties).toMatchObject({ flood: 1, area_ha: 0.72 });
      expect(output.features[0].geometry.coordinates).toHaveLength(2);
      const [longitude, latitude] = output.features[0].geometry.coordinates[0][0];
      expect(longitude).toBeGreaterThan(80);
      expect(longitude).toBeLessThan(90);
      expect(latitude).toBeGreaterThan(25);
      expect(latitude).toBeLessThan(31);
    } finally {
      ds.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
