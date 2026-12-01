import { BadRequestException } from '@nestjs/common';
import AdmZip from 'adm-zip';
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import gdal from './gdal.js';
import { AnalysisService } from './analysis.service.js';
import { UploadService } from './upload.service.js';

function uploaded(buffer: Buffer, originalname: string): Express.Multer.File {
  return { buffer, originalname, fieldname: 'file', encoding: '7bit', mimetype: 'application/zip',
    size: buffer.length, stream: Readable.from([]), destination: '', filename: '', path: '' };
}

describe('boundary uploads', () => {
  const service = new UploadService(new AnalysisService());

  it('reprojects zipped shapefiles and rebuilds a missing index', () => {
    const folder = mkdtempSync(join(tmpdir(), 'watershed-test-'));
    const path = join(folder, 'layer.shp');
    const names = ['layer.shp', 'layer.shx', 'layer.dbf', 'layer.prj'];
    try {
      const dataset = gdal.drivers.get('ESRI Shapefile').create(path);
      const projection = gdal.SpatialReference.fromProj4('+proj=utm +zone=44 +datum=WGS84 +units=m +no_defs');
      const layer = dataset.layers.create('layer', projection, gdal.Polygon);
      const geometry = gdal.Geometry.fromGeoJson({ type: 'Polygon', coordinates: [[[83.45, 28.26], [83.46, 28.26], [83.46, 28.27], [83.45, 28.27], [83.45, 28.26]]] });
      geometry.srs = gdal.SpatialReference.fromProj4('+proj=longlat +datum=WGS84 +no_defs');
      geometry.transformTo(projection);
      const feature = new gdal.Feature(layer);
      feature.setGeometry(geometry); layer.features.add(feature);
      dataset.close();

      const archive = new AdmZip();
      for (const name of names.filter(name => !name.endsWith('.shx'))) archive.addFile(name, readFileSync(join(folder, name)));
      const [result] = service.parse(uploaded(archive.toBuffer(), 'boundary.zip'));
      expect(result.getEnvelope().minX).toBeCloseTo(83.45, 4);
      expect(result.getEnvelope().maxY).toBeCloseTo(28.27, 4);
    } finally {
      for (const name of names) if (existsSync(join(folder, name))) unlinkSync(join(folder, name));
      rmdirSync(folder);
    }
  });

  it('rejects invalid archives', () => {
    expect(() => service.parse(uploaded(Buffer.from('not a zip'), 'boundary.zip'))).toThrow(BadRequestException);
  });

  it('accepts multiple GeoJSON features and rejects invalid or excessive features', () => {
    const polygon = { type: 'Polygon', coordinates: [[[83, 28], [84, 28], [84, 29], [83, 29], [83, 28]]] };
    const feature = (geometry: unknown) => ({ type: 'Feature', properties: {}, geometry });
    const file = (features: unknown[]) => uploaded(Buffer.from(JSON.stringify({ type: 'FeatureCollection', features })), 'area.geojson');
    expect(service.parse(file([feature(polygon), feature(polygon)]))).toHaveLength(2);
    expect(() => service.parse(file([feature(polygon), feature(null)]))).toThrow(BadRequestException);
    expect(() => service.parse(file(Array.from({ length: 4 }, () => feature(polygon))))).toThrow(BadRequestException);
  });

  it('returns each shapefile feature separately in WGS84', () => {
    const folder = mkdtempSync(join(tmpdir(), 'watershed-multiple-'));
    const names = ['layer.shp', 'layer.shx', 'layer.dbf', 'layer.prj'];
    try {
      const dataset = gdal.drivers.get('ESRI Shapefile').create(join(folder, 'layer.shp'));
      const layer = dataset.layers.create('layer', gdal.SpatialReference.fromEPSG(4326), gdal.Polygon);
      for (const x of [83, 83.5]) {
        const feature = new gdal.Feature(layer);
        feature.setGeometry(gdal.Geometry.fromGeoJson({ type: 'Polygon', coordinates: [[[x, 28], [x + 1, 28], [x + 1, 29], [x, 29], [x, 28]]] }));
        layer.features.add(feature);
      }
      dataset.close();
      const archive = new AdmZip();
      for (const name of names) if (existsSync(join(folder, name))) archive.addFile(name, readFileSync(join(folder, name)));
      const geometries = service.parse(uploaded(archive.toBuffer(), 'boundary.zip'));
      expect(geometries).toHaveLength(2);
      expect(geometries.map(geometry => geometry.getEnvelope().minX)).toEqual([83, 83.5]);
    } finally {
      for (const name of names) if (existsSync(join(folder, name))) unlinkSync(join(folder, name));
      rmdirSync(folder);
    }
  });
});
