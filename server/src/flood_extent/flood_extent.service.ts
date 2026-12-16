import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Dataset, Geometry, SpatialReference } from 'gdal-async';
import gdal from '../watershed/gdal.js';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { isUUID, validate } from 'class-validator';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import AdmZip from 'adm-zip';
import { FloodExtentEntity } from '../database/entities/flood_extent.entity.js';
import type { FloodInputSources } from '../database/entities/flood_extent.entity.js';
import { AnalyzeFloodDto, FloodIndex } from './dto/analyze-flood.dto.js';
import { removeSmallFloodPatches } from './flood_extent.math.js';
import { savePreview } from './flood_extent.preview.js';

export interface UploadedFields {
  nir?: Express.Multer.File[];
  red?: Express.Multer.File[];
  green?: Express.Multer.File[];
  swir?: Express.Multer.File[];
  stack?: Express.Multer.File[];
  aoi?: Express.Multer.File[];
}

/** band roles each index needs, in (numerator-a, b) order */
const ROLE_PAIRS: Record<FloodIndex, [string, string]> = {
  NDVI: ['red', 'nir'], // red is the reference grid
  NDWI: ['green', 'nir'], // McFeeters
  MNDWI: ['green', 'swir'], // Xu (green-swir)
  NDWI_GAO: ['nir', 'swir'], // Gao vegetation/water
};

/** flood = index > thr (true) or index < thr (false) */
const FLOOD_ABOVE: Record<FloodIndex, boolean> = {
  NDVI: false,
  NDWI: true,
  MNDWI: true,
  NDWI_GAO: false,
};

interface Grid {
  width: number;
  height: number;
  geoTransform: number[];
  srs: SpatialReference;
}

@Injectable()
export class FloodExtentService {
  private readonly uploadRoot = this.resolveUploadRoot();

  constructor(
    @InjectRepository(FloodExtentEntity)
    private readonly floodExtents: Repository<FloodExtentEntity>,
  ) {}

  private resolveUploadRoot(): string {
    const configuredPath = process.env.UPLOADS_PATH;
    if (configuredPath && !path.isAbsolute(configuredPath)) {
      throw new Error('UPLOADS_PATH must be an absolute path');
    }
    return configuredPath || path.resolve('uploads');
  }

  // ------------------------------------------------------------ entry point
  async analyze(rawConfig: string, files: UploadedFields = {}, userId: number) {
    let jobDir: string | undefined;
    let saved = false;
    try {
      const dto = await this.parseAndValidate(rawConfig);
      const jobId = randomUUID();
      jobDir = path.join(this.uploadRoot, jobId);
      const sources = this.resolveSources(dto, files);
      const inputDir = path.join(jobDir, 'inputs');
      fs.mkdirSync(inputDir, { recursive: true });
      const aPath = path.join(inputDir, 'a.tif');
      const bPath = sources.a.path === sources.b.path ? aPath : path.join(inputDir, 'b.tif');
      fs.copyFileSync(sources.a.path, aPath);
      if (bPath !== aPath) fs.copyFileSync(sources.b.path, bPath);
      const aoi = files.aoi?.[0] ? path.join(inputDir, 'aoi.geojson') : null;
      if (aoi && files.aoi?.[0]) fs.copyFileSync(files.aoi[0].path, aoi);
      const inputs: FloodInputSources = {
        a: { path: aPath, band: sources.a.band },
        b: { path: bPath, band: sources.b.band },
        aoi,
      };
      const result = await this.runAnalysis(dto, inputs, jobId, userId);
      saved = true;
      return result;
    } finally {
      Object.values(files)
        .flat()
        .forEach((f) => fs.rmSync(f.path, { force: true }));
      if (!saved && jobDir) fs.rmSync(jobDir, { recursive: true, force: true });
    }
  }

  async recalculate(jobId: string, config: unknown, userId: number) {
    if (!isUUID(jobId)) throw new BadRequestException('Invalid job ID');
    const record = await this.floodExtents.findOneBy({ public_id: jobId, user_id: userId });
    if (!record) throw new NotFoundException('Flood analysis not found');
    if (!record.input_sources) {
      throw new BadRequestException('Original inputs are unavailable; upload the TIFFs again');
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new BadRequestException('Body must contain threshold and minPixels');
    }
    const dto = await this.parseAndValidate(JSON.stringify({
      ...config, index: record.spectral_indices, mode: 'bands',
    }));
    return this.runAnalysis(dto, record.input_sources, jobId, userId, record);
  }

  private async runAnalysis(
    dto: AnalyzeFloodDto,
    sources: FloodInputSources,
    jobId: string,
    userId: number,
    record?: FloodExtentEntity,
  ) {
    const datasets = new Set<Dataset>();
    const revision = randomUUID();
    const jobDir = path.join(this.uploadRoot, jobId, revision);
    let saved = false;
    try {
      fs.mkdirSync(jobDir, { recursive: true });
      const aoiPath = sources.aoi;

      // 2. open band A to learn the grid + verify AOI is fully inside
      let dsA = gdal.open(sources.a.path);
      datasets.add(dsA);
      if (!dsA.srs)
        throw new BadRequestException(`Raster has no CRS: ${sources.a.path}`);
      if (aoiPath) this.assertAoiInside(aoiPath, dsA);

      // 3. read both bands, cropped to AOI / aligned to band A's grid
      dsA = this.prepareGrid(dsA, sources.a.band, aoiPath);
      datasets.add(dsA);
      const gridSrs = dsA.srs;
      if (!gridSrs)
        throw new BadRequestException(`Raster has no CRS: ${sources.a.path}`);
      const grid: Grid = {
        width: dsA.rasterSize.x,
        height: dsA.rasterSize.y,
        geoTransform: [...this.requireGeoTransform(dsA)],
        srs: gridSrs,
      };
      let dsB = gdal.open(sources.b.path);
      datasets.add(dsB);
      if (!dsB.srs)
        throw new BadRequestException(`Raster has no CRS: ${sources.b.path}`);
      dsB = this.prepareGrid(dsB, sources.b.band, aoiPath);
      datasets.add(dsB);

      const dataA = this.readAsFloat(dsA, aoiPath ? 1 : sources.a.band);
      const dataB = this.readAligned(dsB, aoiPath ? 1 : sources.b.band, grid);

      // 4. index
      const { idx, valid } = dto.index === 'NDVI'
        ? this.computeIndex(dataB, dataA)
        : this.computeIndex(dataA, dataB);

      const threshold = dto.threshold;

      // 6. flood mask and four-connected patch filtering
      const maskDs = this.buildMask(idx, valid, dto.index, threshold, grid, dto.minPixels);
      datasets.add(maskDs);

      // 7. outputs
      const maskPath = path.join(jobDir, 'flood_mask.tif');
      const geojsonPath = path.join(jobDir, 'extent.geojson');
      const shapePath = path.join(jobDir, 'flood_extent.shp');
      const zipPath = path.join(jobDir, 'flood_extent.zip');
      const previewPath = path.join(jobDir, 'preview.png');
      this.saveGeoTIFF(maskDs, maskPath);
      const polygons = this.polygonize(maskDs, shapePath, geojsonPath, zipPath);
      const mask = maskDs.bands.get(1).pixels.read(0, 0, grid.width, grid.height, new Uint8Array(grid.width * grid.height));
      savePreview(idx, mask, grid.width, grid.height, dto.index, previewPath);

      const cleanedSrs = maskDs.srs;
      const cleanedGeoTransform = this.requireGeoTransform(maskDs);
      const pixelHa = cleanedSrs?.isProjected()
        ? Math.abs(cleanedGeoTransform[1] * cleanedGeoTransform[5]) / 1e4
        : null;

      const results = {
        jobId,
        index: dto.index,
        threshold,
        appliedOtsu: false,
        minPixels: dto.minPixels,
        polygons,
        areaHa:
          pixelHa !== null
            ? Number((this.floodedPixels(maskDs) * pixelHa).toFixed(2))
            : null,
        histogram: this.histogram(idx, valid),
        files: {
          geojson: `/api/flood-extent/results/${jobId}/${revision}/extent.geojson`,
          maskTif: `/api/flood-extent/results/${jobId}/${revision}/flood_mask.tif`,
          shapefile: `/api/flood-extent/results/${jobId}/${revision}/flood_extent.zip`,
          preview: `/api/flood-extent/results/${jobId}/${revision}/preview.png`,
        },
      };
      const geometry: unknown = JSON.parse(fs.readFileSync(geojsonPath, 'utf8'));
      await this.floodExtents.save({
        id: record?.id,
        public_id: jobId,
        user_id: userId,
        name: record?.name ?? dto.name?.trim() ?? `${dto.index} flood analysis ${jobId}`,
        resulting_image: previewPath,
        preview_url: results.files.preview,
        input_sources: sources,
        spectral_indices: dto.index,
        geometry,
        results,
      });
      saved = true;
      return results;
    } finally {
      for (const dataset of Array.from(datasets).reverse()) dataset.close();
      if (!saved) fs.rmSync(jobDir, { recursive: true, force: true });
    }
  }

  serveResult(jobId: string, name: string, revision?: string) {
    const safe = path.basename(name); // prevent path traversal
    if (!isUUID(jobId)) throw new NotFoundException('Result not found');
    if (revision && !isUUID(revision)) throw new NotFoundException('Result not found');
    const file = path.join(this.uploadRoot, jobId, ...(revision ? [revision] : []), safe);
    if (!fs.existsSync(file))
      throw new NotFoundException(`${safe} not found for job ${jobId}`);
    return file;
  }

  // ------------------------------------------------------------ validation
  private async parseAndValidate(raw: string): Promise<AnalyzeFloodDto> {
    let parsed: object;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new BadRequestException('body.config must be a JSON string');
    }
    const dto = Object.assign(new AnalyzeFloodDto(), parsed);
    const errors = await validate(dto);
    if (errors.length) throw new BadRequestException(errors.toString());
    if (
      dto.threshold !== undefined &&
      (dto.threshold < -1 || dto.threshold > 1)
    ) {
      throw new BadRequestException('threshold must be within [-1, 1]');
    }
    return dto;
  }

  private resolveSources(dto: AnalyzeFloodDto, files: UploadedFields) {
    const [roleA, roleB] = ROLE_PAIRS[dto.index];
    const pick = (role: string) => {
      if (dto.mode === 'stack') {
        const bandNo = dto.bandMap?.[role];
        if (!files.stack?.[0] || !Number.isInteger(bandNo) || bandNo === undefined || bandNo < 1) {
          throw new BadRequestException(
            `stack mode: provide 1 tif + bandMap.${role}`,
          );
        }
        return { path: files.stack[0].path, band: bandNo };
      }
      const f = files[role as keyof UploadedFields]?.[0];
      if (!f) throw new BadRequestException(`missing file for band "${role}"`);
      return { path: f.path, band: 1 };
    };
    return { a: pick(roleA), b: pick(roleB) };
  }

  // ------------------------------------------------------------ AOI
  private assertAoiInside(aoiPath: string, ds: Dataset) {
    const aoi = gdal.open(aoiPath);
    try {
      const layer = aoi.layers.get(0);
      if (!layer) throw new BadRequestException('AOI file contains no features');
      const layerSrs = layer.srs;
      if (!layerSrs) throw new BadRequestException('AOI has no CRS');
      const rasterSrs = ds.srs;
      if (!rasterSrs) throw new BadRequestException('Raster has no CRS');
      const footprint = this.rasterFootprint(ds);
      let featureCount = 0;
      for (const f of layer.features) {
        featureCount++;
        const geometry = f.getGeometry();
        if (!geometry)
          throw new BadRequestException(
            'AOI contains a feature with no geometry',
          );
        if (!(geometry instanceof gdal.Polygon) && !(geometry instanceof gdal.MultiPolygon)) {
          throw new BadRequestException('AOI geometry must be a polygon');
        }
        if (geometry.isEmpty() || !geometry.isValid()) {
          throw new BadRequestException('AOI contains an invalid or empty polygon');
        }
        const g = geometry.clone();
        g.transform(new gdal.CoordinateTransformation(
          gdal.SpatialReference.fromProj4(layerSrs.toProj4()),
          gdal.SpatialReference.fromProj4(rasterSrs.toProj4()),
        ));
        if (!g.difference(footprint).isEmpty()) {
          throw new BadRequestException('AOI must be fully inside the imagery');
        }
      }
      if (!featureCount) throw new BadRequestException('AOI file contains no features');
    } finally {
      aoi.close();
    }
  }

  private rasterFootprint(ds: Dataset): Geometry {
    const gt = this.requireGeoTransform(ds);
    const { x: w, y: h } = ds.rasterSize;
    const point = (x: number, y: number) => [
      gt[0] + x * gt[1] + y * gt[2],
      gt[3] + x * gt[4] + y * gt[5],
    ];
    return gdal.Geometry.fromGeoJson({
      type: 'Polygon',
      coordinates: [[point(0, 0), point(w, 0), point(w, h), point(0, h), point(0, 0)]],
    });
  }

  private requireGeoTransform(ds: Dataset): number[] {
    const geoTransform = ds.geoTransform;
    if (!geoTransform || geoTransform.length < 6) {
      throw new BadRequestException('Raster has no valid geotransform');
    }
    return geoTransform;
  }

  private prepareGrid(ds: Dataset, bandNo: number, aoiPath: string | null): Dataset {
    if (!aoiPath) return ds;
    const rasterSrs = ds.srs;
    if (!rasterSrs) throw new BadRequestException('Raster has no CRS');
    const aoi = gdal.open(aoiPath);
    try {
      const layer = aoi.layers.get(0);
      if (!layer?.srs) throw new BadRequestException('AOI has no CRS');
      const targetSrs = gdal.SpatialReference.fromProj4(rasterSrs.toProj4());
      const transform = new gdal.CoordinateTransformation(
        gdal.SpatialReference.fromProj4(layer.srs.toProj4()),
        targetSrs,
      );
      const toPixels = new gdal.CoordinateTransformation(targetSrs, ds);
      const vector = gdal.drivers.get('Memory').create('');
      try {
        const projected = vector.layers.create('aoi', targetSrs, gdal.wkbUnknown);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const item of layer.features) {
          const input = item.getGeometry();
          if (!input) throw new BadRequestException('AOI contains a feature with no geometry');
          const geometry = input.clone();
          geometry.transform(transform);
          const feature = new gdal.Feature(projected);
          feature.setGeometry(geometry);
          projected.features.add(feature);
          const pixels = geometry.clone();
          pixels.transform(toPixels);
          const envelope = pixels.getEnvelope();
          minX = Math.min(minX, envelope.minX);
          minY = Math.min(minY, envelope.minY);
          maxX = Math.max(maxX, envelope.maxX);
          maxY = Math.max(maxY, envelope.maxY);
        }
        if (!Number.isFinite(minX)) throw new BadRequestException('AOI file contains no features');
        const x = Math.max(0, Math.floor(minX));
        const y = Math.max(0, Math.floor(minY));
        const width = Math.min(ds.rasterSize.x, Math.ceil(maxX)) - x;
        const height = Math.min(ds.rasterSize.y, Math.ceil(maxY)) - y;
        if (width <= 0 || height <= 0) throw new BadRequestException('AOI does not overlap the raster');

        const cropped = gdal.translate('flood-crop', ds, [
          '-of', 'MEM', '-srcwin', String(x), String(y), String(width), String(height),
        ]);
        try {
          const data = this.readAsFloat(cropped, bandNo);
          const mask = gdal.open('aoi-mask', 'w', 'MEM', width, height, 1, gdal.GDT_Byte);
          try {
            mask.srs = rasterSrs;
            mask.geoTransform = this.requireGeoTransform(cropped);
            gdal.rasterize(mask, vector, ['-burn', '1']);
            const selected = mask.bands.get(1).pixels.read(0, 0, width, height, new Uint8Array(width * height));
            for (let i = 0; i < data.length; i++) if (!selected[i]) data[i] = 0;
          } finally {
            mask.close();
          }
          const output = gdal.open('cropped-band', 'w', 'MEM', width, height, 1, gdal.GDT_Float32);
          try {
            output.srs = rasterSrs;
            output.geoTransform = this.requireGeoTransform(cropped);
            output.bands.get(1).pixels.write(0, 0, width, height, data);
            return output;
          } catch (error) {
            output.close();
            throw error;
          }
        } finally {
          cropped.close();
        }
      } finally {
        vector.close();
      }
    } finally {
      aoi.close();
    }
  }

  // ------------------------------------------------------------ raster math
  private readAsFloat(ds: Dataset, bandNo: number): Float32Array {
    if (!Number.isInteger(bandNo) || bandNo < 1 || bandNo > ds.bands.count()) {
      throw new BadRequestException(`Raster band ${bandNo} does not exist`);
    }
    const band = ds.bands.get(bandNo);
    return band.pixels.read(
      0,
      0,
      ds.rasterSize.x,
      ds.rasterSize.y,
      new Float32Array(ds.rasterSize.x * ds.rasterSize.y),
      { data_type: gdal.GDT_Float32 },
    );
  }

  private readAligned(ds: Dataset, bandNo: number, ref: Grid): Float32Array {
    const srs = ds.srs;
    if (!srs) throw new BadRequestException('Raster has no CRS');
    const transform = this.requireGeoTransform(ds);
    const data = this.readAsFloat(ds, bandNo);
    if (
      ds.rasterSize.x === ref.width &&
      ds.rasterSize.y === ref.height &&
      transform.every((value, i) => value === ref.geoTransform[i]) &&
      srs.isSame(ref.srs)
    ) return data;

    const source = gdal.open('alignment-source', 'w', 'MEM', ds.rasterSize.x, ds.rasterSize.y, 1, gdal.GDT_Float32);
    const target = gdal.open('alignment-target', 'w', 'MEM', ref.width, ref.height, 1, gdal.GDT_Float32);
    try {
      source.srs = srs;
      source.geoTransform = transform;
      source.bands.get(1).pixels.write(0, 0, ds.rasterSize.x, ds.rasterSize.y, data);
      target.srs = ref.srs;
      target.geoTransform = ref.geoTransform;
      gdal.reprojectImage({ src: source, dst: target, s_srs: srs, t_srs: ref.srs, resampling: gdal.GRA_Bilinear });
      return this.readAsFloat(target, 1);
    } finally {
      target.close();
      source.close();
    }
  }

  private computeIndex(a: Float32Array, b: Float32Array) {
    if (a.length !== b.length) throw new BadRequestException('Raster bands are not aligned');
    const n = a.length;
    const idx = new Float32Array(n);
    const valid = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const va = a[i];
      const vb = b[i];
      if (va > 0 && vb > 0 && Number.isFinite(va) && Number.isFinite(vb)) {
        idx[i] = (va - vb) / (va + vb);
        valid[i] = 1;
      } else {
        idx[i] = NaN;
      }
    }
    return { idx, valid };
  }

  private histogram(idx: Float32Array, valid: Uint8Array, bins = 64): number[] {
    const h = new Array(bins).fill(0);
    for (let i = 0; i < idx.length; i++) {
      if (!valid[i]) continue;
      h[
        Math.min(bins - 1, Math.max(0, Math.floor(((idx[i] + 1) / 2) * bins)))
      ]++;
    }
    return h;
  }

  // ------------------------------------------------------------ mask -> vectors
  private buildMask(
    idx: Float32Array,
    valid: Uint8Array,
    index: FloodIndex,
    thr: number,
    grid: Grid,
    minPixels: number,
  ): Dataset {
    const above = FLOOD_ABOVE[index];
    const mask = new Uint8Array(idx.length);
    for (let i = 0; i < idx.length; i++) {
      mask[i] = valid[i] && (above ? idx[i] > thr : idx[i] < thr) ? 1 : 0;
    }
    removeSmallFloodPatches(mask, grid.width, minPixels);
    const ds = gdal.open(
      'mask',
      'w',
      'MEM',
      grid.width,
      grid.height,
      1,
      gdal.GDT_Byte,
    );
    ds.geoTransform = grid.geoTransform;
    ds.srs = grid.srs;
    ds.bands.get(1).pixels.write(0, 0, grid.width, grid.height, mask);
    return ds;
  }

  private floodedPixels(ds: Dataset): number {
    const { x: w, y: h } = ds.rasterSize;
    const data = ds.bands
      .get(1)
      .pixels.read(0, 0, w, h, new Uint8Array(w * h), {
        data_type: gdal.GDT_Byte,
      });
    let n = 0;
    for (let i = 0; i < data.length; i++) n += data[i] === 1 ? 1 : 0;
    return n;
  }

  private saveGeoTIFF(ds: Dataset, outPath: string) {
    const { x: w, y: h } = ds.rasterSize;
    const out = gdal.drivers
      .get('GTiff')
      .create(outPath, w, h, 1, gdal.GDT_Byte, ['COMPRESS=LZW']);
    out.srs = ds.srs;
    out.geoTransform = ds.geoTransform;
    out.bands
      .get(1)
      .pixels.write(
        0,
        0,
        w,
        h,
        ds.bands
          .get(1)
          .pixels.read(0, 0, w, h, new Uint8Array(w * h), {
            data_type: gdal.GDT_Byte,
          }),
      );
    out.close();
  }

  private polygonize(maskDs: Dataset, shapePath: string, geojsonPath: string, zipPath: string): number {
    const sourceSrs = maskDs.srs;
    if (!sourceSrs) throw new BadRequestException('Raster has no CRS');
    const vector = gdal.drivers.get('Memory').create('');
    try {
      const source = vector.layers.create('flood', sourceSrs, gdal.wkbPolygon);
      source.fields.add(new gdal.FieldDefn('flood', gdal.OFTInteger));
      const band = maskDs.bands.get(1);
      gdal.polygonize({ src: band, mask: band, dst: source, pixValField: 0 });

      let count = 0;
      const shape = gdal.drivers.get('ESRI Shapefile').create(shapePath);
      try {
        const geojson = gdal.drivers.get('GeoJSON').create(geojsonPath);
        try {
          const wgs84 = gdal.SpatialReference.fromProj4('+proj=longlat +datum=WGS84 +no_defs');
          const shapeLayer = shape.layers.create('flood_extent', sourceSrs, gdal.wkbPolygon);
          const jsonLayer = geojson.layers.create('extent', wgs84, gdal.wkbPolygon);
          const projected = sourceSrs.isProjected();
          for (const layer of [shapeLayer, jsonLayer]) {
            layer.fields.add(new gdal.FieldDefn('flood', gdal.OFTInteger));
            if (projected) layer.fields.add(new gdal.FieldDefn('area_ha', gdal.OFTReal));
          }
          const transformation = new gdal.CoordinateTransformation(
            gdal.SpatialReference.fromProj4(sourceSrs.toProj4()),
            wgs84,
          );
          for (const item of source.features) {
            const geometry = item.getGeometry();
            if (!(geometry instanceof gdal.Polygon)) throw new Error('Polygonization produced a non-polygon geometry');
            const area = projected ? geometry.getArea() / 1e4 : null;
            const shapeFeature = new gdal.Feature(shapeLayer);
            shapeFeature.setGeometry(geometry);
            shapeFeature.fields.set('flood', 1);
            if (area !== null) shapeFeature.fields.set('area_ha', area);
            shapeLayer.features.add(shapeFeature);

            const jsonGeometry = geometry.clone();
            jsonGeometry.transform(transformation);
            const jsonFeature = new gdal.Feature(jsonLayer);
            jsonFeature.setGeometry(jsonGeometry);
            jsonFeature.fields.set('flood', 1);
            if (area !== null) jsonFeature.fields.set('area_ha', area);
            jsonLayer.features.add(jsonFeature);
            count++;
          }
        } finally {
          geojson.close();
        }
      } finally {
        shape.close();
      }
      const zip = new AdmZip();
      const base = shapePath.slice(0, -4);
      for (const extension of ['.shp', '.shx', '.dbf', '.prj', '.cpg']) {
        const file = base + extension;
        if (fs.existsSync(file)) zip.addLocalFile(file);
      }
      zip.writeZip(zipPath);
      return count;
    } finally {
      vector.close();
    }
  }
}
