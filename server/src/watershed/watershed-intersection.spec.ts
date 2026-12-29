import { Test } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import type { ExecutionContext, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AnalysisService } from './analysis.service.js';
import { LayerProcessService } from './layer-process.service.js';
import { UploadService } from './upload.service.js';
import { WatershedController } from './watershed.controller.js';
import { RiverStreamsService } from './river-streams.service.js';
import { ReportsService } from './reports.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';

const square = (x: number) => ({
  type: 'Polygon',
  coordinates: [[[x, 28], [x + 1, 28], [x + 1, 29], [x, 29], [x, 28]]],
});

describe('intersection endpoints', () => {
  let app: INestApplication;
  const analysis = new AnalysisService();
  const analyze = vi.spyOn(analysis, 'analyze').mockReturnValue({
    results: { area_km2: 1 } as ReturnType<AnalysisService['analyze']>['results'],
    layers: {} as ReturnType<AnalysisService['analyze']>['layers'],
  });
  const save = vi.fn().mockResolvedValue({ id: 42, public_id: 'fa4bfddd-df31-4b52-aab3-bc3800952d4d' });
  const geometry = vi.fn();
  const mapLayers = vi.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [WatershedController],
      providers: [
        { provide: AnalysisService, useValue: analysis }, UploadService,
        { provide: LayerProcessService, useValue: { mapLayers } },
        { provide: AuthService, useValue: { current: () => ({ id: 1 }) } },
        { provide: ReportsService, useValue: { save, geometry } },
        { provide: RiverStreamsService, useValue: {} },
      ],
    }).overrideGuard(AuthGuard).useValue({
      canActivate: (context: ExecutionContext) => {
        context.switchToHttp().getRequest().user = { id: 1 };
        return true;
      },
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => { await app.close(); vi.restoreAllMocks(); });
  beforeEach(() => { analyze.mockClear(); save.mockClear(); geometry.mockReset(); mapLayers.mockReset(); });

  it('checks report ownership before passing saved geometry to the layer process', async () => {
    const id = 'fa4bfddd-df31-4b52-aab3-bc3800952d4d';
    geometry.mockResolvedValueOnce(square(83)).mockRejectedValueOnce(new NotFoundException());
    mapLayers.mockResolvedValue({ buildings: { error: 'unavailable' }, wards: { error: 'unavailable' } });
    await request(app.getHttpServer()).get(`/api/watershed/report/${id}/layers`).expect(200);
    expect(geometry).toHaveBeenCalledWith(1, id);
    expect(mapLayers).toHaveBeenCalledOnce();
    expect(mapLayers).toHaveBeenCalledWith(square(83));
    await request(app.getHttpServer()).get(`/api/watershed/report/${id}/layers`).expect(404);
    expect(mapLayers).toHaveBeenCalledOnce();
  });

  it('passes the intersection to the existing pipeline and saves that geometry', async () => {
    const response = await request(app.getHttpServer()).post('/api/watershed/analyze')
      .send({ geometries: [square(83), square(83.25), square(83.5)] }).expect(201);
    expect(analyze).toHaveBeenCalledOnce();
    expect(analyze.mock.calls[0][0].getArea()).toBeCloseTo(0.5);
    expect(response.body.geometry).toEqual(save.mock.calls[0][2]);
    expect(response.body.report_id).toBe(42);
    expect(response.body.report_public_id).toBe('fa4bfddd-df31-4b52-aab3-bc3800952d4d');
  });

  it('returns and saves metadata on the result GeoJSON without affecting geometry validation', async () => {
    const response = await request(app.getHttpServer()).post('/api/watershed/analyze')
      .send({ geometry: { ...square(83), metadata: { source: ['untrusted'] } } }).expect(201);
    expect(response.body.geometry).toMatchObject({
      type: 'Polygon',
      coordinates: square(83).coordinates,
      metadata: {
        source: ['Google', 'OpenStreetMap (OSM)', 'Microsoft', 'Meta'],
        data_provider: 'Antarikchya Pratisthan Nepal (APN)',
        description: 'Geospatial data for post-disaster damage assessment and impact analysis.',
        methodology: 'Assessment of selected areas using geospatial information, including building footprints, population distribution, administrative ward boundaries, and other relevant geographic features.',
      },
    });
    expect(save.mock.calls[0][2]).toEqual(response.body.geometry);
    expect(save.mock.calls[0][3]).toEqual(response.body.results);
    expect(JSON.parse(analysis.validate(save.mock.calls[0][2]).toJSON())).toEqual(square(83));
  });

  it('rejects non-overlap before analysis', async () => {
    await request(app.getHttpServer()).post('/api/watershed/analyze')
      .send({ geometries: [square(83), square(85)] }).expect(400);
    expect(analyze).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('parses uploaded features and supports the existing single-file analysis endpoint', async () => {
    const collection = Buffer.from(JSON.stringify({
      type: 'FeatureCollection',
      features: [square(83), square(83.5)].map(geometry => ({ type: 'Feature', properties: {}, geometry })),
    }));
    const preview = await request(app.getHttpServer()).post('/api/watershed/boundary')
      .attach('file', collection, 'boundary.geojson').expect(201);
    expect(preview.body.geometries).toHaveLength(2);
    await request(app.getHttpServer()).post('/api/watershed/analyze')
      .attach('file', collection, 'boundary.geojson').expect(201);
    expect(analyze.mock.calls[0][0].getArea()).toBeCloseTo(0.5);
  });
});
