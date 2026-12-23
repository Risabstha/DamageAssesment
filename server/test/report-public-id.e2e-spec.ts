import { ReportEntity } from '../src/database/entities/report.entity.js';
import { AddReportPublicId1796019000000 } from '../src/database/migrations/1796019000000-add-report-public-id.js';
import { AllowAnonymousReports1796019600000 } from '../src/database/migrations/1796019600000-allow-anonymous-reports.js';
import { createTestDatabase, closeTestDatabase } from './postgres.js';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WatershedController } from '../src/watershed/watershed.controller.js';
import { AnalysisService } from '../src/watershed/analysis.service.js';
import { UploadService } from '../src/watershed/upload.service.js';
import { ReportsService } from '../src/watershed/reports.service.js';
import { WatershedRepository } from '../src/watershed/watershed.respository.js';
import { RiverStreamsService } from '../src/watershed/river-streams.service.js';
import { AuthService } from '../src/auth/auth.service.js';
import { CreateAccountsAndReports1796011200000 } from '../src/database/migrations/1796011200000-create-accounts-and-reports.js';
import { CreateRoles1796012400000 } from '../src/database/migrations/1796012400000-create-roles.js';

describe('report public ID migration', () => {
  it('persists analysis GeoJSON metadata and returns it when reopening a report', async () => {
    const database = await createTestDatabase([
      CreateAccountsAndReports1796011200000,
      CreateRoles1796012400000,
      AddReportPublicId1796019000000,
      AllowAnonymousReports1796019600000,
    ]);
    try {
      if (database.options.type !== 'postgres' || !database.options.schema?.startsWith('test_'))
        throw new Error('Report tests require an isolated PostgreSQL schema.');
      const schema = `"${database.options.schema}"`;
      await database.query(`ALTER TABLE ${schema}.reports ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`);
      await database.query(`
        INSERT INTO ${schema}.users (id, username, email, salt, password_hash, role_id)
        VALUES (1, 'metadatauser', 'metadatauser@example.com', 'salt', 'hash', 1)
      `);
      const analysis = new AnalysisService();
      vi.spyOn(analysis, 'analyze').mockReturnValue({
        results: { area_km2: 1 } as ReturnType<AnalysisService['analyze']>['results'],
        layers: {} as ReturnType<AnalysisService['analyze']>['layers'],
      });
      const module = await Test.createTestingModule({
        controllers: [WatershedController],
        providers: [
          { provide: AnalysisService, useValue: analysis }, UploadService,
          ReportsService, WatershedRepository,
          { provide: getRepositoryToken(ReportEntity), useValue: database.getRepository(ReportEntity) },
          { provide: AuthService, useValue: { current: () => ({ id: 1 }) } },
          { provide: RiverStreamsService, useValue: {} },
        ],
      }).compile();
      const app = module.createNestApplication();
      try {
        await app.init();
        const response = await request(app.getHttpServer()).post('/api/watershed/analyze')
          .send({ name: 'Metadata', geometry: {
            type: 'Polygon',
            coordinates: [[[83, 28], [84, 28], [84, 29], [83, 29], [83, 28]]],
          } }).expect(201);
        const stored = await database.getRepository(ReportEntity).findOneByOrFail({ public_id: response.body.report_public_id });
        expect(stored.geometry).toEqual(response.body.geometry);
        expect(stored.results).toEqual(response.body.results);
        expect(await module.get(ReportsService).detail(1, stored.public_id, 'owner-public-id'))
          .toMatchObject({ geometry: response.body.geometry });
        expect(JSON.parse(analysis.validate(stored.geometry).toJSON())).toEqual({
          type: 'Polygon',
          coordinates: response.body.geometry.coordinates,
        });
      } finally {
        await app.close();
        vi.restoreAllMocks();
      }
    } finally {
      await closeTestDatabase(database);
    }
  });

  it('backfills unique UUIDs without changing existing report data and assigns UUIDs to new reports', async () => {
    const database = await createTestDatabase();
    const runner = database.createQueryRunner();
    try {
      if (database.options.type !== 'postgres' || !database.options.schema?.startsWith('test_'))
        throw new Error('Public ID tests require an isolated PostgreSQL schema.');
      const prefix = `"${database.options.schema}"`;
      const migration = new AddReportPublicId1796019000000();
      await migration.down(runner);
      await database.query(`
        INSERT INTO ${prefix}.users (id, username, email, salt, password_hash, role_id)
        VALUES (1, 'reportuser', 'reportuser@example.com', 'salt', 'hash', 1);
        INSERT INTO ${prefix}.reports (user_id, name, geometry, results, area_km2)
        VALUES (1, 'First', '{}', '{}', 1), (1, 'Second', '{}', '{}', 2);
      `);
      const before = await database.query(`SELECT * FROM ${prefix}.reports ORDER BY id`);
      await migration.up(runner);
      const reports = await database.getRepository(ReportEntity).find({ order: { id: 'ASC' } });
      expect(reports).toHaveLength(2);
      for (const report of reports)
        expect(report.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(reports[0].public_id).not.toBe(reports[1].public_id);
      expect(await database.query(`
        SELECT id, user_id, name, geometry, results, area_km2, created_at FROM ${prefix}.reports ORDER BY id
      `)).toEqual(before);
      const created = await database.getRepository(ReportEntity).save({
        user_id: 1, name: 'New', geometry: {}, results: {}, area_km2: 3,
      });
      expect(created.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect([reports[0].public_id, reports[1].public_id]).not.toContain(created.public_id);
      await expect(database.getRepository(ReportEntity).update(created.id, { public_id: reports[0].public_id }))
        .rejects.toMatchObject({ driverError: { code: '23505', constraint: 'reports_public_id_key' } });
      await expect(database.query(`UPDATE ${prefix}.reports SET public_id = NULL WHERE id = $1`, [created.id]))
        .rejects.toMatchObject({ driverError: { code: '23502' } });
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });

  it('allows anonymous reports without losing existing ownership or silently deleting data on rollback', async () => {
    const database = await createTestDatabase();
    const runner = database.createQueryRunner();
    try {
      if (database.options.type !== 'postgres' || !database.options.schema?.startsWith('test_'))
        throw new Error('Report tests require an isolated PostgreSQL schema.');
      const prefix = `"${database.options.schema}"`;
      await database.query(`
        INSERT INTO ${prefix}.users (id, username, email, salt, password_hash, role_id)
        VALUES (1, 'owner', 'owner@example.com', 'salt', 'hash', 1)
      `);
      const reports = database.getRepository(ReportEntity);
      const owner = await reports.save({ user_id: 1, name: 'Owner', geometry: {}, results: {}, area_km2: 1 });
      const anonymous = await reports.save({ user_id: null, name: 'Anonymous', geometry: {}, results: {}, area_km2: 2 });
      await expect(reports.save({ user_id: 99999, name: 'Invalid owner', geometry: {}, results: {}, area_km2: 1 }))
        .rejects.toMatchObject({ driverError: { code: '23503' } });
      const migration = new AllowAnonymousReports1796019600000();
      await expect(migration.down(runner)).rejects.toMatchObject({ driverError: { code: '23502' } });
      expect((await reports.findOneByOrFail({ id: anonymous.id })).user_id).toBeNull();
      await reports.delete(anonymous.id);
      await migration.down(runner);
      await expect(reports.save({ user_id: null, name: 'No owner', geometry: {}, results: {}, area_km2: 2 }))
        .rejects.toMatchObject({ driverError: { code: '23502' } });
      await migration.up(runner);
      expect((await reports.findOneByOrFail({ id: owner.id })).user_id).toBe(1);
      expect((await reports.save({ user_id: null, name: 'New anonymous', geometry: {}, results: {}, area_km2: 3 })).user_id).toBeNull();
    } finally {
      await runner.release();
      await closeTestDatabase(database);
    }
  });
});
