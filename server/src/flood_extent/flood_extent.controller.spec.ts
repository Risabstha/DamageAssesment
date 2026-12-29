import { UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, mkdirSync, rmSync, rmdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import request from 'supertest';
import { AuthService } from '../auth/auth.service.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { SessionService } from '../auth/session.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import { FloodExtentController, FloodResultController } from './flood_extent.controller.js';
import { FloodExtentService } from './flood_extent.service.js';
import { FloodUploadInterceptor } from './flood_extent.upload.js';
import { FloodExtentRepository } from './flood_extent.repository.js';
import { FloodExtentReportService } from './flood_extent_report.service.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';

describe('FloodExtentController', () => {
  it('restricts history and report details to the authenticated owner', async () => {
    const job = 'c93ea9b1-a319-4040-9817-5e86144c30a0';
    const requireUser = vi.fn()
      .mockRejectedValueOnce(new UnauthorizedException('Please sign in.'))
      .mockResolvedValue({ id: 42 });
    const created = new Date('2026-01-01T10:00:00Z');
    const rows = [{ id: job, name: 'Flood', spectral_indices: 'NDWI', created_at: created, updated_at: created }];
    const listByOwner = vi.fn().mockResolvedValue({ rows, total: 11 });
    const findByOwner = vi.fn().mockImplementation((id: string, userId: number) =>
      userId === 42 && id === job ? {
        id: 123, public_id: job, user_id: 42, name: 'Flood', spectral_indices: 'NDWI',
        input_sources: { a: { path: '/private/stack.tif', band: 2 }, b: { path: '/private/stack.tif', band: 4 }, aoi: '/private/aoi.geojson' },
        resulting_image: { preview_img: '/private/preview.png' },
        geometry: { type: 'FeatureCollection', features: [] },
        results: { jobId: job }, created_at: created, updated_at: created,
      } : null,
    );
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard, FloodExtentReportService,
        { provide: AuthService, useValue: { requireUser } },
        { provide: FloodExtentService, useValue: {} },
        { provide: FloodExtentRepository, useValue: { listByOwner, findByOwner } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const server = app.getHttpServer();
      await request(server).get('/api/flood-extent/history/1/10').expect(401);
      const history = await request(server).get('/api/flood-extent/history/2/10').expect('Cache-Control', 'private, no-store').expect(200);
      expect(listByOwner).toHaveBeenCalledWith(42, { page: 2, limit: 10 });
      expect(history.body).toMatchObject({ page: 2, limit: 10, total: 11, totalPages: 2, reports: [{ id: job }] });
      await request(server).get('/api/flood-extent/history/0/10').expect(400);
      await request(server).get('/api/flood-extent/history/1/101').expect(400);
      await request(server).get('/api/flood-extent/report/not-a-uuid').expect(400);
      const detail = await request(server).get(`/api/flood-extent/report/${job}`).expect('Cache-Control', 'private, no-store').expect(200);
      expect(findByOwner).toHaveBeenCalledWith(job, 42);
      expect(detail.body).toMatchObject({
        id: job, name: 'Flood', geometry: { type: 'FeatureCollection', features: [] },
        results: { jobId: job }, inputs: { mode: 'stack', firstBand: 2, secondBand: 4, hasAoi: true },
      });
      expect(JSON.stringify(detail.body)).not.toContain('/private/');
      expect(detail.body).not.toHaveProperty('user_id');
      findByOwner.mockResolvedValueOnce({
        public_id: job, name: 'Older report', spectral_indices: 'NDWI',
        input_sources: null, geometry: {}, results: {}, created_at: created, updated_at: created,
      });
      const older = await request(server).get(`/api/flood-extent/report/${job}`).expect(200);
      expect(older.body.inputs).toBeNull();
      requireUser.mockResolvedValue({ id: 43 });
      await request(server).get(`/api/flood-extent/report/${job}`).expect(404);
    } finally {
      await app.close();
    }
  });

  it('requires authentication and passes the authenticated user to analysis', async () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-controller-'));
    const requireUser = vi.fn()
      .mockRejectedValueOnce(new UnauthorizedException('Please sign in.'))
      .mockResolvedValueOnce({ id: 42 });
    const analyze = vi.fn().mockResolvedValue({ jobId: 'job' });
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard,
        { provide: AuthService, useValue: { requireUser } },
        FloodUploadInterceptor,
        { provide: FloodExtentReportService, useValue: {} },
        { provide: FloodExtentService, useValue: { analyze, createUploadJob: () => ({ jobId: 'job', inputDir: root }) } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      await request(app.getHttpServer()).post('/api/flood-extent/analyze').expect(401);
      expect(analyze).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .post('/api/flood-extent/analyze')
        .field('config', '{"index":"NDWI","mode":"bands","threshold":0,"minPixels":0}')
        .expect(201);
      expect(analyze).toHaveBeenCalledOnce();
      expect(analyze.mock.calls[0][0]).toMatchObject({ index: 'NDWI', mode: 'bands', threshold: 0, minPixels: 0 });
      expect(analyze.mock.calls[0][2]).toBe(42);
      expect(analyze.mock.calls[0][3]).toBe('job');
    } finally {
      await app.close();
      rmdirSync(root);
    }
  });

  it('uploads directly into the job directory and removes failed uploads', async () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-upload-'));
    vi.stubEnv('UPLOADS_PATH', root);
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard, FloodUploadInterceptor, FloodExtentService,
        { provide: FloodExtentReportService, useValue: {} },
        { provide: AuthService, useValue: { requireUser: vi.fn().mockResolvedValue({ id: 42 }) } },
        { provide: FloodExtentRepository, useValue: {} },
      ],
    }).compile();
    const service = module.get(FloodExtentService);
    const analyze = vi.spyOn(service, 'analyze').mockImplementation(async (_config, files, _userId, jobId) => {
      const file = files.stack?.[0];
      if (!file) throw new Error('Missing stack');
      expect(file.destination).toBe(join(root, jobId, 'inputs'));
      expect(readFileSync(file.path, 'utf8')).toBe('tiff data');
      return {
        jobId, index: 'NDWI', threshold: 0, minPixels: 1,
        polygons: 0, areaHa: null, histogram: [],
        files: { geojson: '', maskTif: '', shapefile: '', preview: '' },
      };
    });
    const app = module.createNestApplication();
    await app.init();
    try {
      const response = await request(app.getHttpServer())
        .post('/api/flood-extent/analyze')
        .attach('stack', Buffer.from('tiff data'), 'input.tif')
        .field('config', '{"index":"NDWI","mode":"stack","bandMap":{"green":1,"nir":2},"threshold":0,"minPixels":1}')
        .expect(201);
      expect(analyze).toHaveBeenCalledOnce();
      service.cleanupUploadJob(response.body.jobId);
      await request(app.getHttpServer())
        .post('/api/flood-extent/analyze')
        .attach('stack', Buffer.from('first'), 'a.tif')
        .attach('stack', Buffer.from('second'), 'b.tif')
        .expect(400);
      expect(readdirSync(root)).toEqual([]);
      for (const config of ['not-json', 'null', '[]', '{}', '{"index":"NDWI","mode":"bands","threshold":null,"minPixels":1}', '{"index":"NDWI","mode":"bands","threshold":0,"minPixels":-1}', '{"index":"NDWI","mode":"bands","threshold":"0.1","minPixels":1}', '{"index":"other","mode":"bands","threshold":0,"minPixels":1}']) {
        await request(app.getHttpServer())
          .post('/api/flood-extent/analyze')
          .attach('stack', Buffer.from('tiff data'), 'input.tif')
          .field('config', config)
          .expect(400);
        expect(readdirSync(root)).toEqual([]);
      }
      expect(analyze).toHaveBeenCalledOnce();
      await request(app.getHttpServer())
        .post('/api/flood-extent/analyze')
        .attach('stack', Buffer.from('tiff data'), 'input.tif')
        .expect(400);
      expect(readdirSync(root)).toEqual([]);
      analyze.mockRestore();
      await request(app.getHttpServer())
        .post('/api/flood-extent/analyze')
        .attach('stack', Buffer.from('tiff data'), 'input.tif')
        .field('config', '{}')
        .expect(400);
      expect(readdirSync(root)).toEqual([]);
      await request(app.getHttpServer())
        .post('/api/flood-extent/analyze')
        .attach('stack', Buffer.from('tiff data'), 'input.tif')
        .field('config', '{"index":"NDWI","mode":"bands","threshold":0,"minPixels":1}')
        .expect(400);
      expect(readdirSync(root)).toEqual([]);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('requires authentication for recalculation and forwards the new settings', async () => {
    const requireUser = vi.fn()
      .mockRejectedValueOnce(new UnauthorizedException('Please sign in.'))
      .mockResolvedValue({ id: 42 });
    const recalculate = vi.fn().mockResolvedValue({ jobId: 'job' });
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard,
        { provide: FloodExtentReportService, useValue: {} },
        { provide: AuthService, useValue: { requireUser } },
        { provide: FloodExtentService, useValue: { recalculate } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const job = 'c93ea9b1-a319-4040-9817-5e86144c30a0';
      await request(app.getHttpServer()).post(`/api/flood-extent/${job}/recalculate`).send({ threshold: 0, minPixels: 1 }).expect(401);
      await request(app.getHttpServer()).post('/api/flood-extent/job/recalculate').send({ threshold: 0, minPixels: 1 }).expect(400);
      for (const body of [{ threshold: 0 }, { minPixels: 1 }, { threshold: 2, minPixels: 1 }, { threshold: 0, minPixels: -1 }, { threshold: null, minPixels: 1 }, { threshold: '0.1', minPixels: 1 }, { threshold: 0, minPixels: 1.5 }, []]) {
        await request(app.getHttpServer()).post(`/api/flood-extent/${job}/recalculate`).send(body).expect(400);
      }
      expect(recalculate).not.toHaveBeenCalled();
      await request(app.getHttpServer()).post(`/api/flood-extent/${job}/recalculate`).send({ threshold: 0, minPixels: 0 }).expect(201);
      expect(recalculate).toHaveBeenCalledWith(job, expect.objectContaining({ threshold: 0, minPixels: 0 }), 42);
    } finally {
      await app.close();
    }
  });

  it('enforces report ownership and admin roles on management routes', async () => {
    const job = 'c93ea9b1-a319-4040-9817-5e86144c30a0';
    const requireUser = vi.fn().mockResolvedValue({ id: 42, role: 'user' });
    const renameByOwner = vi.fn().mockResolvedValue({ affected: 1 });
    const deleteByOwner = vi.fn().mockResolvedValue([job]);
    const adminList = vi.fn().mockResolvedValue({ rows: [], total: 0 });
    const adminDeleteMany = vi.fn().mockResolvedValue([job]);
    const cleanupUploadJob = vi.fn();
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard, RolesGuard, FloodExtentReportService,
        { provide: AuthService, useValue: { requireUser } },
        { provide: FloodExtentService, useValue: { cleanupUploadJob } },
        { provide: FloodExtentRepository, useValue: { renameByOwner, deleteByOwner, adminList, adminDeleteMany } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      await request(app.getHttpServer()).put(`/api/flood-extent/report/${job}/rename`)
        .send({ name: '  Flood report  ' }).expect(200).expect({ success: true, name: 'Flood report' });
      expect(renameByOwner).toHaveBeenCalledWith(job, 42, 'Flood report');
      await request(app.getHttpServer()).put(`/api/flood-extent/report/${job}/rename`).send({ name: ' ' }).expect(400);
      await request(app.getHttpServer()).get('/api/flood-extent/admin/reports/1/10').expect(403);
      await request(app.getHttpServer()).delete('/api/flood-extent/admin/reports/many').send({ ids: [job] }).expect(403);
      expect(adminList).not.toHaveBeenCalled();
      expect(adminDeleteMany).not.toHaveBeenCalled();
      requireUser.mockResolvedValue({ id: 43, role: 'admin' });
      await request(app.getHttpServer()).get('/api/flood-extent/admin/reports/by-email/2/5')
        .query({ email: 'owner@example.com' }).expect(200);
      expect(adminList).toHaveBeenCalledWith('admin', { page: 2, limit: 5 }, 'owner@example.com');
      await request(app.getHttpServer()).delete('/api/flood-extent/admin/reports/many').send({ ids: [job] }).expect(403);
      requireUser.mockResolvedValue({ id: 44, role: 'superadmin' });
      await request(app.getHttpServer()).delete('/api/flood-extent/admin/reports/many').send({ ids: [job, job] }).expect(400);
      await request(app.getHttpServer()).delete('/api/flood-extent/admin/reports/many')
        .send({ ids: [job] }).expect(200).expect({ success: true, deleted: 1 });
      expect(cleanupUploadJob).toHaveBeenCalledWith(job);
      await request(app.getHttpServer()).delete(`/api/flood-extent/report/${job}`).expect(200);
      expect(deleteByOwner).toHaveBeenCalledWith(job, 44);
    } finally {
      await app.close();
    }
  });

  it('reports file cleanup failures after attempting all deleted jobs', async () => {
    const cleanupUploadJob = vi.fn().mockImplementationOnce(() => { throw new Error('disk error'); });
    const reports = { adminDeleteMany: vi.fn().mockResolvedValue(['first', 'second']) };
    const module = await Test.createTestingModule({
      providers: [
        FloodExtentReportService,
        { provide: FloodExtentService, useValue: { cleanupUploadJob } },
        { provide: FloodExtentRepository, useValue: reports },
      ],
    }).compile();
    const service = module.get(FloodExtentReportService);
    await expect(service.adminDeleteMany(['first', 'second']))
      .rejects.toThrow('Reports were deleted, but files could not be removed for: first');
    expect(cleanupUploadJob).toHaveBeenCalledTimes(2);
    expect(cleanupUploadJob).toHaveBeenLastCalledWith('second');
  });

  it('returns result files in admin lists and handles older reports without them', async () => {
    const date = new Date('2026-01-01T10:00:00Z');
    const base = {
      user_username: 'Owner', user_email: 'owner@example.test',
      name: 'Flood', spectral_indices: 'NDWI', created_at: date, updated_at: date,
    };
    const files = { preview: '/api/flood-extent/results/example/preview.png', geojson: 'extent.geojson' };
    const adminList = vi.fn().mockResolvedValue({
      rows: [
        { ...base, internal_id: 1, id: 'one', results: { files, threshold: 0.1 } },
        { ...base, internal_id: 2, id: 'two', results: {} },
        { ...base, internal_id: 3, id: 'three', results: { files: 'invalid' } },
      ],
      total: 3,
    });
    const module = await Test.createTestingModule({
      providers: [
        FloodExtentReportService,
        { provide: FloodExtentService, useValue: {} },
        { provide: FloodExtentRepository, useValue: { adminList } },
      ],
    }).compile();
    const service = module.get(FloodExtentReportService);
    const result = await service.adminList('admin', { page: 1, limit: 10 });
    expect(result.reports.map(report => report.results)).toEqual([files, null, null]);
    expect(result.reports[0].results).not.toHaveProperty('threshold');
  });

  it('serves only visible reports’ saved result files to administrators', async () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-admin-preview-'));
    vi.stubEnv('UPLOADS_PATH', root);
    const job = 'c93ea9b1-a319-4040-9817-5e86144c30a0';
    const revision = '46824f44-af06-4c94-8d59-07b73adf4f41';
    mkdirSync(join(root, job, revision), { recursive: true });
    writeFileSync(join(root, job, revision, 'preview.png'), 'preview');
    writeFileSync(join(root, job, revision, 'extent.geojson'), '{}');
    writeFileSync(join(root, job, revision, 'flood_mask.tif'), 'mask');
    writeFileSync(join(root, job, revision, 'flood_extent.zip'), 'shape');
    writeFileSync(join(root, job, 'preview.png'), 'legacy');
    const requireUser = vi.fn().mockRejectedValueOnce(new UnauthorizedException('Please sign in.'))
      .mockResolvedValue({ id: 1, role: 'user' });
    const rootUrl = `/api/flood-extent/results/${job}/${revision}`;
    const adminDetail = vi.fn().mockResolvedValue({ results: { files: {
      preview: `${rootUrl}/preview.png`, geojson: `${rootUrl}/extent.geojson`,
      maskTif: `${rootUrl}/flood_mask.tif`, shapefile: `${rootUrl}/flood_extent.zip`,
    } } });
    const module = await Test.createTestingModule({
      controllers: [FloodResultController],
      providers: [
        AuthGuard, FloodExtentService,
        { provide: AuthService, useValue: { requireUser } },
        { provide: FloodExtentRepository, useValue: { adminDetail, findByOwner: vi.fn().mockResolvedValue(null) } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const url = `${rootUrl}/preview.png`;
      await request(app.getHttpServer()).get(url).expect(401);
      await request(app.getHttpServer()).get(url).expect(404);
      await request(app.getHttpServer()).get(`${rootUrl}/extent.geojson`).expect(404);
      expect(adminDetail).not.toHaveBeenCalled();
      requireUser.mockResolvedValue({ id: 2, role: 'admin' });
      await request(app.getHttpServer()).get(url)
        .expect('Content-Type', /image\/png/).expect('Cache-Control', 'private, no-store').expect(200)
        .expect(response => expect(response.body.toString()).toBe('preview'));
      expect(adminDetail).toHaveBeenLastCalledWith('admin', job);
      for (const [name, type] of [
        ['extent.geojson', /application\/geo\+json/], ['flood_mask.tif', /image\/tiff/],
        ['flood_extent.zip', /application\/zip/], ['preview.png', /image\/png/],
      ] as const) {
        await request(app.getHttpServer()).get(`${rootUrl}/${name}`)
          .expect('Content-Type', type).expect('Cache-Control', 'private, no-store').expect(200);
      }
      await request(app.getHttpServer()).get(`${rootUrl}/inputs`).expect(404);
      await request(app.getHttpServer()).get(`/api/flood-extent/results/${job}/preview.png`).expect(404);
      adminDetail.mockResolvedValueOnce(null);
      await request(app.getHttpServer()).get(url).expect(404);
      adminDetail.mockResolvedValueOnce(null);
      await request(app.getHttpServer()).get(`${rootUrl}/extent.geojson`).expect(404);
      requireUser.mockResolvedValue({ id: 3, role: 'superadmin' });
      await request(app.getHttpServer()).get(`${rootUrl}/extent.geojson`).expect(200);
      expect(adminDetail).toHaveBeenLastCalledWith('superadmin', job);
      adminDetail.mockResolvedValueOnce({ results: { files: { preview: `/api/flood-extent/results/${job}/preview.png` } } });
      await request(app.getHttpServer()).get(`/uploads/${job}/preview.png`).expect(200);
      adminDetail.mockResolvedValueOnce({ results: { files: { preview: `/api/flood-extent/results/${job}/inputs/preview.png` } } });
      await request(app.getHttpServer()).get(url).expect(404);
      adminDetail.mockResolvedValueOnce({ results: { files: { geojson: `${rootUrl}/flood_mask.tif` } } });
      await request(app.getHttpServer()).get(`${rootUrl}/extent.geojson`).expect(404);
      adminDetail.mockResolvedValueOnce({ results: { files: { maskTif: `/api/flood-extent/results/${job}/flood_mask.tif` } } });
      await request(app.getHttpServer()).get(`${rootUrl}/flood_mask.tif`).expect(404);
      adminDetail.mockResolvedValueOnce({ results: {} });
      await request(app.getHttpServer()).get(url).expect(404);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('requires a valid owner session for both result URL forms', async () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-route-'));
    vi.stubEnv('UPLOADS_PATH', root);
    const job = 'c93ea9b1-a319-4040-9817-5e86144c30a0';
    const revision = '46824f44-af06-4c94-8d59-07b73adf4f41';
    const jobDir = join(root, job);
    mkdirSync(join(jobDir, revision), { recursive: true });
    mkdirSync(join(jobDir, 'inputs'));
    writeFileSync(join(jobDir, revision, 'preview.png'), 'preview');
    writeFileSync(join(jobDir, 'preview.png'), 'legacy');
    writeFileSync(join(jobDir, 'inputs', 'a.tif'), 'private input');
    const findByOwner = vi.fn(async (_job: string, userId: number) => userId === 42 ? { id: 1 } : null);
    const ownerToken = 'a'.repeat(64);
    const otherToken = 'b'.repeat(64);
    const digest = (token: string) => createHash('sha256').update(token).digest('hex');
    const users = new Map([
      [digest(ownerToken), { id: 42, role: { name: 'user' } }],
      [digest(otherToken), { id: 43, role: { name: 'user' } }],
    ]);
    const module = await Test.createTestingModule({
      controllers: [FloodResultController],
      providers: [
        AuthGuard, FloodExtentService, SessionService,
        { provide: AuthRepository, useValue: { findSessionUser: async (hash: string) => users.get(hash) ?? null } },
        {
          provide: AuthService,
          inject: [SessionService],
          useFactory: (sessions: SessionService) => ({
            requireUser: async (req: Request) => {
              const user = await sessions.validate(req);
              if (!user) throw new UnauthorizedException('Please sign in.');
              return user;
            },
          }),
        },
        { provide: FloodExtentRepository, useValue: { findByOwner } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      for (const prefix of ['/api/flood-extent/results', '/uploads']) {
        const url = `${prefix}/${job}/${revision}/preview.png`;
        await request(app.getHttpServer()).get(url).expect(401);
        await request(app.getHttpServer()).get(url).set('Cookie', `damage_assessment_session=${'c'.repeat(64)}`).expect(401);
        await request(app.getHttpServer()).get(url).set('Cookie', `damage_assessment_session=${otherToken}`).expect(404);
        await request(app.getHttpServer()).get(url).set('Cookie', `damage_assessment_session=${ownerToken}`)
          .expect('Content-Type', /image\/png/).expect('Cache-Control', 'private, no-store').expect(200);
        await request(app.getHttpServer()).get(`${prefix}/${job}/preview.png`)
          .set('Cookie', `damage_assessment_session=${ownerToken}`).expect(200);
        await request(app.getHttpServer()).get(`${prefix}/${job}/inputs/a.tif`)
          .set('Cookie', `damage_assessment_session=${ownerToken}`).expect(404);
        await request(app.getHttpServer()).get(`${prefix}/${job}/${revision}/a.tif`)
          .set('Cookie', `damage_assessment_session=${ownerToken}`).expect(404);
      }
      await request(app.getHttpServer()).get('/uploads/public/unowned.png')
        .set('Cookie', `damage_assessment_session=${ownerToken}`).expect(404);
      users.delete(digest(ownerToken));
      await request(app.getHttpServer()).get(`/uploads/${job}/${revision}/preview.png`)
        .set('Cookie', `damage_assessment_session=${ownerToken}`).expect(401);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
