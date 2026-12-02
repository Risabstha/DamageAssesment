import { BadRequestException, Logger } from '@nestjs/common';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnalysisService, MAX_BUILDING_FOOTPRINTS, MAX_WARD_BOUNDARIES } from './analysis.service.js';
import gdal from './gdal.js';

function square(west: number, south: number, size: number) {
  return [[[west, south], [west + size, south], [west + size, south + size], [west, south + size], [west, south]]];
}

describe('watershed geometry', () => {
  const analysis = new AnalysisService();
  const polygon = { type: 'Polygon', coordinates: [[[83, 28], [83.01, 28], [83.01, 28.01], [83, 28.01], [83, 28]]] };

  it('accepts a feature collection and retains its geometry', () => {
    const geom = analysis.validate({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: polygon }] });
    expect(geom.name).toBe('POLYGON');
    expect(geom.getEnvelope().minX).toBe(83);
  });

  it('rejects non-polygon and out-of-range input', () => {
    expect(() => analysis.validate({ type: 'Point', coordinates: [83, 28] })).toThrow(BadRequestException);
    expect(() => analysis.validate({ type: 'Polygon', coordinates: [[[181, 28], [182, 28], [182, 29], [181, 28]]] })).toThrow(BadRequestException);
  });

  it('intersects two or three boundaries while preserving a single boundary', () => {
    const one = { type: 'Polygon', coordinates: square(83, 28, 1) };
    const two = { type: 'Polygon', coordinates: square(83.25, 28.25, 1) };
    const three = { type: 'Polygon', coordinates: square(83.5, 28.5, 1) };
    const geometries = analysis.validateBoundaries([one, two, three]);
    expect(analysis.intersection([geometries[0]]).getArea()).toBeCloseTo(1);
    expect(analysis.intersection(geometries.slice(0, 2)).getArea()).toBeCloseTo(0.75 ** 2);
    expect(analysis.intersection(geometries).getArea()).toBeCloseTo(0.25);
  });

  it('rejects disjoint, edge-touching, invalid and excessive boundaries', () => {
    const one = { type: 'Polygon', coordinates: square(83, 28, 1) };
    const disjoint = { type: 'Polygon', coordinates: square(85, 28, 1) };
    const touching = { type: 'Polygon', coordinates: square(84, 28, 1) };
    for (const other of [disjoint, touching])
      expect(() => analysis.intersection(analysis.validateBoundaries([one, other]))).toThrow('must overlap');
    expect(() => analysis.validateBoundaries([])).toThrow(BadRequestException);
    expect(() => analysis.validateBoundaries([one, one, one, one])).toThrow(BadRequestException);
    expect(() => analysis.validateBoundaries([one, { type: 'Point', coordinates: [83, 28] }])).toThrow(BadRequestException);
  });

  it('keeps polygonal overlap when another part only touches an edge', () => {
    const multipart = { type: 'MultiPolygon', coordinates: [square(83, 28, 1), square(85, 28, 1)] };
    const other = { type: 'Polygon', coordinates: [[[83.5, 28], [85, 28], [85, 29], [83.5, 29], [83.5, 28]]] };
    expect(analysis.intersection(analysis.validateBoundaries([multipart, other])).getArea()).toBeCloseTo(0.5);
  });

  it('uses the bundled PROJ database for EPSG lookup', () => {
    expect(gdal.SpatialReference.fromEPSG(4326).toProj4()).toContain('+proj=longlat');
  });
});

describe('watershed map layers', () => {
  const previous = process.env.WATERSHED_DATA_DIR;
  let directory: string;
  let analysis: AnalysisService;
  const nearby = { type: 'Polygon', coordinates: square(82.99995, 27.99995, 0.00021) };
  const everything = { type: 'Polygon', coordinates: square(82.99, 27.99, 0.04) };

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'watershed-layers-'));
    await mkdir(join(directory, 'buildings'));
    await mkdir(join(directory, 'nepal_wards'));
    await mkdir(join(directory, 'Population'));
    const population = gdal.drivers.get('ESRI Shapefile').create(join(directory, 'Population', 'nepal_polygon.shp'));
    const cells = population.layers.create('nepal_polygon', gdal.SpatialReference.fromEPSG(4326), gdal.Polygon);
    cells.fields.add(new gdal.FieldDefn('VALUE', gdal.OFTInteger));
    for (const [west, south, size, value] of [
      [83.00075, 28.0003, 0.00001, 11], [83.00105, 28.0003, 0.00001, 22],
      [83.00099, 28.0003, 0.00005, 5], [83.0001, 28.0003, 0.00001, 100],
    ]) {
      const feature = new gdal.Feature(cells);
      feature.setGeometry(gdal.Geometry.fromGeoJson({ type: 'Polygon', coordinates: square(west, south, size) }));
      feature.fields.set('VALUE', value);
      cells.features.add(feature);
    }
    population.close();
    // One more building than the display limit, 200 per row; the first has two parts.
    const dataset = gdal.open(join(directory, 'buildings', 'osm_google_microsoft_buildings_NPL.fgb'), 'w', 'FlatGeobuf');
    const layer = dataset.layers.create('buildings', gdal.SpatialReference.fromProj4('+proj=longlat +datum=WGS84 +no_defs'), gdal.wkbMultiPolygon);
    layer.fields.add(new gdal.FieldDefn('building', gdal.OFTString));
    for (let index = 0; index <= MAX_BUILDING_FOOTPRINTS; index++) {
      const west = 83 + (index % 200) * 0.0001 + 0.00000004, south = 28 + Math.floor(index / 200) * 0.0001;
      const feature = new gdal.Feature(layer);
      feature.setGeometry(gdal.Geometry.fromGeoJson({
        type: 'MultiPolygon',
        coordinates: index === 0 ? [square(west, south, 0.00002), square(west + 0.00003, south, 0.00002)] : [square(west, south, 0.00005)],
      }));
      if (index % 2 === 0) feature.fields.set('building', 'house');
      layer.features.add(feature);
    }
    dataset.close();
    await writeFile(join(directory, 'nepal_wards', 'npl_admin4.geojson'), JSON.stringify({
      type: 'FeatureCollection',
      features: Array.from({ length: MAX_WARD_BOUNDARIES + 1 }, (_, index) => ({
        type: 'Feature',
        properties: { DISTRICT: 'Kaski', GaPa_NaPa: 'Pokhara', Type_GN: 'Mahanagarpalika', NEW_WARD_N: index + 1, STATE_CODE: '4', Area_SQKM: 0.0123 },
        geometry: { type: 'Polygon', coordinates: square(83 + (index % 20) * 0.001 + 0.000004, 28 + Math.floor(index / 20) * 0.001, 0.001) },
      })),
    }));
    process.env.WATERSHED_DATA_DIR = directory;
    analysis = new AnalysisService();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (previous === undefined) delete process.env.WATERSHED_DATA_DIR;
    else process.env.WATERSHED_DATA_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  });

  it('uses the dataset mount instead of an inherited Windows DATA_PATH', () => {
    const previousPath = process.env.DATA_PATH;
    process.env.DATA_PATH = 'Z:\\missing-host-datasets';
    try {
      const mounted = new AnalysisService();
      const layers = mounted.mapLayers(mounted.validate(nearby));
      expect(layers.buildings).not.toHaveProperty('error');
      expect(layers.wards).not.toHaveProperty('error');
    } finally {
      if (previousPath === undefined) delete process.env.DATA_PATH;
      else process.env.DATA_PATH = previousPath;
    }
  });

  it('returns intersecting footprints and ward boundaries with rounded coordinates, apart from the statistics', () => {
    const { results, layers } = analysis.analyze(analysis.validate(nearby));
    expect(results.buildings).toEqual({
      total: 4,
      by_type: expect.arrayContaining([{ type: 'house', count: 2 }, { type: 'unclassified', count: 2 }]),
    });
    expect(results.wards).toMatchObject({ ward_count: 1 });
    expect(JSON.stringify(results)).not.toContain('MultiPolygon');
    if ('error' in layers.buildings || 'error' in layers.wards) throw new Error('Map layers failed.');
    expect(layers.buildings).toMatchObject({ limit: MAX_BUILDING_FOOTPRINTS, exceeded: false, footprints: { type: 'MultiPolygon' } });
    const footprints = layers.buildings.footprints?.coordinates ?? [];
    expect(footprints).toHaveLength(5);
    expect(footprints).toContainEqual(square(83, 28, 0.00002).map(ring => ring.map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))])));
    expect(footprints.flat(2).every(([x, y]) => Number(x.toFixed(6)) === x && Number(y.toFixed(6)) === y)).toBe(true);
    expect(layers.wards).toMatchObject({ limit: MAX_WARD_BOUNDARIES, exceeded: false });
    expect(layers.wards.boundaries?.features).toEqual([{
      type: 'Feature',
      properties: { district: 'Kaski', municipality: 'Pokhara', ward_number: '1', area_km2: 0, population: 0, buildings: 4 },
      geometry: { type: 'MultiPolygon', coordinates: [[[[83, 28], [83.001, 28], [83.001, 28.001], [83, 28.001], [83, 28]]]] },
    }]);
    expect(analysis.mapLayers(analysis.validate(nearby))).toEqual(layers);
  });

  it('calculates ward statistics only within the selection, including features crossing ward edges', () => {
    const selection = { type: 'Polygon', coordinates: [[[83.00072, 28.00022], [83.00128, 28.00022],
      [83.00128, 28.00068], [83.00072, 28.00068], [83.00072, 28.00022]]] };
    const { results, layers } = analysis.analyze(analysis.validate(selection));
    if ('error' in layers.wards || !layers.wards.boundaries || 'error' in results.population || 'error' in results.buildings)
      throw new Error('Analysis failed.');
    const features = layers.wards.boundaries.features.sort((a, b) => a.properties.ward_number.localeCompare(b.properties.ward_number));
    expect(features).toHaveLength(2);
    expect(features[0].properties).toMatchObject({ ward_number: '1', population: 16, buildings: 20 });
    expect(features[1].properties).toMatchObject({ ward_number: '2', population: 27, buildings: 15 });
    expect(results.population.total).toBe(38);
    expect(results.buildings.total).toBe(30);
    const areas = features.map(feature => feature.properties.area_km2);
    if (areas.some(area => typeof area !== 'number')) throw new Error('Ward area failed.');
    expect(Number(areas[0]) + Number(areas[1])).toBeCloseTo(results.area_km2, 2);
  });

  it('returns zero ward statistics when the selection only touches a ward edge', () => {
    const selection = { type: 'Polygon', coordinates: [[[82.999904, 28.0002], [83.000004, 28.0002],
      [83.000004, 28.0003], [82.999904, 28.0003], [82.999904, 28.0002]]] };
    const layers = analysis.mapLayers(analysis.validate(selection));
    if ('error' in layers.wards || !layers.wards.boundaries) throw new Error('Ward outlines failed.');
    expect(layers.wards.boundaries.features[0].properties).toMatchObject({ area_km2: 0, buildings: 0, population: 0 });
  });

  it('preserves ward outlines and reports unavailable datasets as errors, not zero counts', async () => {
    const missing = await mkdtemp(join(tmpdir(), 'watershed-ward-errors-'));
    try {
      await mkdir(join(missing, 'nepal_wards'));
      await copyFile(join(directory, 'nepal_wards', 'npl_admin4.geojson'), join(missing, 'nepal_wards', 'npl_admin4.geojson'));
      process.env.WATERSHED_DATA_DIR = missing;
      const layers = new AnalysisService().mapLayers(new AnalysisService().validate(nearby));
      if ('error' in layers.wards || !layers.wards.boundaries) throw new Error('Ward outlines failed.');
      expect(layers.wards.boundaries.features[0].properties.population).toEqual({ error: expect.stringContaining('ward population') });
      expect(layers.wards.boundaries.features[0].properties.buildings).toEqual({ error: expect.stringContaining('ward buildings') });
    } finally {
      process.env.WATERSHED_DATA_DIR = directory;
      await rm(missing, { recursive: true, force: true });
    }
  });

  it('omits layers above their display limits while still counting every building and ward', () => {
    const { results, layers } = analysis.analyze(analysis.validate(everything));
    expect(results.buildings).toMatchObject({ total: MAX_BUILDING_FOOTPRINTS + 1 });
    expect(results.wards).toMatchObject({ ward_count: MAX_WARD_BOUNDARIES + 1 });
    const omitted = {
      buildings: { limit: MAX_BUILDING_FOOTPRINTS, exceeded: true, footprints: null },
      wards: { limit: MAX_WARD_BOUNDARIES, exceeded: true, boundaries: null },
    };
    expect(layers).toEqual(omitted);
    expect(analysis.mapLayers(analysis.validate(everything))).toEqual(omitted);
  });
});
