import { UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AuthService } from '../auth/auth.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import { FloodExtentController } from './flood_extent.controller.js';
import { FloodExtentService } from './flood_extent.service.js';

describe('FloodExtentController', () => {
  it('requires authentication and passes the authenticated user to analysis', async () => {
    const requireUser = vi.fn()
      .mockRejectedValueOnce(new UnauthorizedException('Please sign in.'))
      .mockResolvedValueOnce({ id: 42 });
    const analyze = vi.fn().mockResolvedValue({ jobId: 'job' });
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard,
        { provide: AuthService, useValue: { requireUser } },
        { provide: FloodExtentService, useValue: { analyze } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      await request(app.getHttpServer()).post('/api/flood-extent/analyze').expect(401);
      expect(analyze).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .post('/api/flood-extent/analyze')
        .field('config', '{"index":"NDWI","mode":"bands"}')
        .expect(201);
      expect(analyze).toHaveBeenCalledOnce();
      expect(analyze.mock.calls[0][0]).toBe('{"index":"NDWI","mode":"bands"}');
      expect(analyze.mock.calls[0][2]).toBe(42);
    } finally {
      await app.close();
    }
  });

  it('requires authentication for recalculation and forwards the new settings', async () => {
    const requireUser = vi.fn()
      .mockRejectedValueOnce(new UnauthorizedException('Please sign in.'))
      .mockResolvedValueOnce({ id: 42 });
    const recalculate = vi.fn().mockResolvedValue({ jobId: 'job' });
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard,
        { provide: AuthService, useValue: { requireUser } },
        { provide: FloodExtentService, useValue: { recalculate } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      await request(app.getHttpServer()).post('/api/flood-extent/job/recalculate').send({ threshold: 0, minPixels: 1 }).expect(401);
      await request(app.getHttpServer()).post('/api/flood-extent/job/recalculate').send({ threshold: 0, minPixels: 1 }).expect(201);
      expect(recalculate).toHaveBeenCalledWith('job', { threshold: 0, minPixels: 1 }, 42);
    } finally {
      await app.close();
    }
  });

  it('serves revisioned preview URLs', async () => {
    const root = mkdtempSync(join(tmpdir(), 'flood-route-'));
    const file = join(root, 'preview.png');
    writeFileSync(file, 'preview');
    const serveResult = vi.fn().mockReturnValue(file);
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard,
        { provide: AuthService, useValue: {} },
        { provide: FloodExtentService, useValue: { serveResult } },
      ],
    }).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      await request(app.getHttpServer())
        .get('/api/flood-extent/results/job/revision/preview.png')
        .expect('Content-Type', /image\/png/)
        .expect(200);
      expect(serveResult).toHaveBeenCalledWith('job', 'preview.png', 'revision');
    } finally {
      await app.close();
      rmSync(file, { force: true });
      rmdirSync(root);
    }
  });
});
