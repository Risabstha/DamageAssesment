import { UnauthorizedException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { AuthService } from '../src/auth/auth.service.js';
import { AuthGuard } from '../src/common/guards/auth/auth.guard.js';
import { RolesGuard } from '../src/common/guards/roles/roles.guard.js';
import { FloodExtentEntity } from '../src/database/entities/flood_extent.entity.js';
import { CreateFloodExtents1796020200000 } from '../src/database/migrations/1796020200000-create-flood-extents.js';
import { AllowLongFloodImagePaths1796020800000 } from '../src/database/migrations/1796020800000-allow-long-flood-image-paths.js';
import { AddFloodPreviewUrl1796021400000 } from '../src/database/migrations/1796021400000-add-flood-preview-url.js';
import { AddFloodInputSources1796022000000 } from '../src/database/migrations/1796022000000-add-flood-input-sources.js';
import { StoreFloodOutputPaths1796022600000 } from '../src/database/migrations/1796022600000-store-flood-output-paths.js';
import { FloodExtentController } from '../src/flood_extent/flood_extent.controller.js';
import { FloodExtentRepository } from '../src/flood_extent/flood_extent.repository.js';
import { FloodExtentService } from '../src/flood_extent/flood_extent.service.js';
import { FloodExtentReportService } from '../src/flood_extent/flood_extent_report.service.js';
import { closeTestDatabase, createTestDatabase } from './postgres.js';

describe('flood report management', () => {
  let database: DataSource;
  let app: INestApplication;
  let root: string;
  const owner = { id: 1, email: 'owner@example.com' };
  const other = { id: 2, email: 'other@example.com' };
  const superadmin = { id: 3, email: 'root@example.com' };

  beforeAll(async () => {
    database = await createTestDatabase([
      CreateFloodExtents1796020200000, AllowLongFloodImagePaths1796020800000,
      AddFloodPreviewUrl1796021400000, AddFloodInputSources1796022000000, StoreFloodOutputPaths1796022600000,
    ]);
    root = mkdtempSync(join(tmpdir(), 'flood-reports-'));
    vi.stubEnv('UPLOADS_PATH', root);
    if (database.options.type !== 'postgres' || !/^test_[0-9a-f]+$/.test(database.options.schema ?? '')) {
      throw new Error('Expected an isolated test schema');
    }
    const schema = `"${database.options.schema}"`;
    await database.query(`
      CREATE TABLE ${schema}.roles (role_id INTEGER PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE ${schema}.users (id INTEGER PRIMARY KEY, username TEXT NOT NULL, email TEXT NOT NULL, role_id INTEGER NOT NULL);
      INSERT INTO ${schema}.roles VALUES (1, 'user'), (2, 'superadmin');
      INSERT INTO ${schema}.users VALUES (1, 'owner', 'owner@example.com', 1),
        (2, 'other', 'other@example.com', 1), (3, 'root', 'root@example.com', 2);
    `);
    const module = await Test.createTestingModule({
      controllers: [FloodExtentController],
      providers: [
        AuthGuard, RolesGuard, FloodExtentService, FloodExtentRepository, FloodExtentReportService,
        { provide: getRepositoryToken(FloodExtentEntity), useValue: database.getRepository(FloodExtentEntity) },
        { provide: AuthService, useValue: {
          requireUser: (req: Request) => {
            const user = req.header('x-test-user');
            if (user === 'owner') return { id: owner.id, role: 'user' };
            if (user === 'other') return { id: other.id, role: 'user' };
            if (user === 'admin') return { id: other.id, role: 'admin' };
            if (user === 'superadmin') return { id: superadmin.id, role: 'superadmin' };
            throw new UnauthorizedException('Please sign in.');
          },
        } },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (database) await closeTestDatabase(database);
    vi.unstubAllEnvs();
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('scopes management, protects superadmin reports and removes files after atomic deletes', async () => {
    const reports = database.getRepository(FloodExtentEntity);
    const make = async (userId: number) => {
      const report = await reports.save({
        user_id: userId, name: 'Flood', spectral_indices: 'NDWI',
        resulting_image: { preview_img: null, shapefile: null, masktif: null, geojson: null },
        input_sources: null, geometry: {}, results: {},
      });
      mkdirSync(join(root, report.public_id));
      writeFileSync(join(root, report.public_id, 'preview.png'), 'preview');
      return report;
    };
    const first = await make(owner.id);
    const second = await make(owner.id);
    const protectedReport = await make(superadmin.id);
    const server = app.getHttpServer();
    const as = (name: string) => ({ 'x-test-user': name });

    await request(server).delete(`/api/flood-extent/${first.public_id}`).expect(401);
    await request(server).delete(`/api/flood-extent/${first.public_id}`).set(as('other')).expect(404);
    await request(server).put(`/api/flood-extent/report/${first.public_id}/rename`).set(as('other'))
      .send({ name: 'Other name' }).expect(404);
    expect(existsSync(join(root, first.public_id, 'preview.png'))).toBe(true);
    await request(server).put(`/api/flood-extent/report/${first.public_id}/rename`).set(as('owner'))
      .send({ name: ' Renamed ' }).expect(200);
    expect((await reports.findOneByOrFail({ id: first.id })).name).toBe('Renamed');

    const list = await request(server).get('/api/flood-extent/admin/reports/by-email/1/1')
      .set(as('admin')).query({ email: owner.email }).expect(200);
    expect(list.body).toMatchObject({ total: 2, totalPages: 2, page: 1, limit: 1 });
    expect(list.body.reports[0]).toMatchObject({ user_email: owner.email, spectral_indices: 'NDWI' });
    await request(server).get(`/api/flood-extent/admin/report/${protectedReport.public_id}`).set(as('admin')).expect(404);
    await request(server).get(`/api/flood-extent/admin/report/${protectedReport.public_id}`).set(as('superadmin')).expect(200);
    await request(server).delete('/api/flood-extent/admin/reports/many').set(as('admin'))
      .send({ ids: [first.public_id] }).expect(403);
    await request(server).delete('/api/flood-extent/admin/reports/many').set(as('superadmin'))
      .send({ ids: [first.public_id, '00000000-0000-4000-8000-000000000000'] }).expect(404);
    expect(await reports.findOneBy({ id: first.id })).not.toBeNull();
    expect(existsSync(join(root, first.public_id))).toBe(true);
    await request(server).delete('/api/flood-extent/admin/reports/many').set(as('superadmin'))
      .send({ ids: [first.public_id, second.public_id] }).expect(200).expect({ success: true, deleted: 2 });
    expect(existsSync(join(root, first.public_id))).toBe(false);
    expect(existsSync(join(root, second.public_id))).toBe(false);
    await request(server).delete('/api/flood-extent/admin/reports/all').set(as('superadmin'))
      .expect(200).expect({ success: true, deleted: 1 });
    expect(existsSync(join(root, protectedReport.public_id))).toBe(false);
  });

  it('waits for a locked recalculation before deleting its report', async () => {
    const reports = database.getRepository(FloodExtentEntity);
    const report = await reports.save({
      user_id: owner.id, name: 'Flood', spectral_indices: 'NDWI',
      resulting_image: { preview_img: null, shapefile: null, masktif: null, geojson: null },
      input_sources: null, geometry: {}, results: {},
    });
    const repository = app.get(FloodExtentRepository);
    let unlock!: () => void;
    let locked!: () => void;
    const acquired = new Promise<void>(resolve => { locked = resolve; });
    const release = new Promise<void>(resolve => { unlock = resolve; });
    const recalculation = repository.withLockedOwner(report.public_id, owner.id, async () => {
      locked();
      await release;
    });
    await acquired;
    let finished = false;
    const deletion = repository.deleteByOwner(report.public_id, owner.id).then(result => {
      finished = true;
      return result;
    });
    try {
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(finished).toBe(false);
    } finally {
      unlock();
      await recalculation;
    }
    expect(await deletion).toEqual([report.public_id]);
    expect(await reports.findOneBy({ id: report.id })).toBeNull();
  });
});
