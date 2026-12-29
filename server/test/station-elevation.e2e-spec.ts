import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { AuthGuard } from '../src/common/guards/auth/auth.guard.js';
import { RolesGuard } from '../src/common/guards/roles/roles.guard.js';
import { DhmHydrologyStation } from '../src/database/entities/dhm_hydrology_station.entity.js';
import type { RedisStore } from '../src/config/redis.store.js';
import { StationManagementController } from '../src/station/station.controller.js';
import { StationService } from '../src/station/station.service.js';
import { StationRepository } from '../src/station/station.repository.js';
import { closeTestDatabase, createTestDatabase } from './postgres.js';

describe('station elevation persistence', () => {
  let database: DataSource;
  let service: StationService;
  let directory: string;
  const previousCsv = process.env.HYDROLOGY_STATIONS_CSV;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'station-elevation-'));
    process.env.HYDROLOGY_STATIONS_CSV = join(directory, 'stations.csv');
    database = await createTestDatabase([]);
    await database.synchronize();
    let cached: string | null = null;
    const redis = {
      getStationConfigurations: async () => cached,
      setStationConfigurations: async (value: string) => { cached = value; },
      invalidateStationConfigurations: async () => { cached = null; },
    };
    service = new StationService(
      new StationRepository(database.getRepository(DhmHydrologyStation)),
      redis as unknown as RedisStore,
    );
  });

  afterAll(async () => {
    service?.onModuleDestroy();
    vi.unstubAllGlobals();
    if (database) await closeTestDatabase(database);
    if (previousCsv === undefined) delete process.env.HYDROLOGY_STATIONS_CSV;
    else process.env.HYDROLOGY_STATIONS_CSV = previousCsv;
    if (directory) {
      try {
        await unlink(join(directory, 'stations.csv'));
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      }
      await rmdir(directory);
    }
  });

  it('stores admin-provided base elevation separately from station observations', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      `<script>var river = ${JSON.stringify(JSON.stringify({
        id: 9001, name: 'Test station', latitude: 27.7, longitude: 85.3,
      }))};</script>`,
    )));

    expect(await service.addNewStation({ station_id: 9001, elevation: 1200 }))
      .toMatchObject({ station_id: 9001, elevation: 1200 });
    await service.updateStation(9001, { elevation: 0 });
    expect(await database.getRepository(DhmHydrologyStation).findOneByOrFail({ station_id: 9001 }))
      .toMatchObject({ elevation: 0 });
    expect((await service.getStations()).stations).toEqual([
      expect.objectContaining({ id: 9001, elevation: null, point_value: null }),
    ]);
    expect(await service.listStationConfigurationsPage({ page: 1, limit: 10 })).toEqual({
      stations: [expect.objectContaining({ station_id: 9001, river_bed_elevation: 0 })],
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it('permanently deletes a station from PostgreSQL and CSV', async () => {
    const repository = database.getRepository(DhmHydrologyStation);
    await repository.save(repository.create({
      station_id: 9002,
      station_name: 'Station to delete',
      latitude: 27.7,
      longitude: 85.3,
      is_active: true,
    }));
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,latitude,longitude,point_value,point_observed_at',
      '9002,9002,Station to delete,27.7,85.3,1,Observation time',
    ].join('\n'));

    expect(await service.deleteStation(9002)).toEqual({ success: true });
    expect(await repository.findOneBy({ station_id: 9002 })).toBeNull();
    expect(await readFile(csvPath, 'utf8')).not.toContain('9002');
    expect((await service.listStationConfigurations()).some(station => station.station_id === 9002)).toBe(false);
  });

  it('searches and atomically deletes multiple stations from PostgreSQL and CSV', async () => {
    const repository = database.getRepository(DhmHydrologyStation);
    await repository.save(repository.create([
      { station_id: 9101, station_name: 'Upper River', is_active: true },
      { station_id: 9102, station_name: 'Lower river', is_active: false },
      { station_id: 9103, station_name: 'Other', is_active: true },
    ]));
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,latitude,longitude',
      '9101,9101,Upper River,27.7,85.3',
      '9102,9102,Lower river,27.7,85.3',
      '9103,9103,Other,27.7,85.3',
    ].join('\n'));
    let cached: string | null = null;
    const redis = {
      getStationConfigurations: async () => cached,
      setStationConfigurations: async (value: string) => { cached = value; },
      invalidateStationConfigurations: async () => { cached = null; },
    };
    const httpService = new StationService(new StationRepository(repository), redis as unknown as RedisStore);
    vi.spyOn(httpService, 'onModuleInit').mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      controllers: [StationManagementController],
      providers: [RolesGuard, { provide: StationService, useValue: httpService }],
    }).overrideGuard(AuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard).useValue({ canActivate: () => true })
      .compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const byName = await request(app.getHttpServer()).get('/api/stations/search/2/1')
        .query({ q: 'RIVER' }).expect(200);
      expect(byName.body).toMatchObject({
        stations: [{ station_id: 9102, is_active: false }], page: 2, limit: 1, total: 2, totalPages: 2,
      });
      const byId = await request(app.getHttpServer()).get('/api/stations/search/1/10')
        .query({ q: '9101' }).expect(200);
      expect(byId.body.stations.map((station: { station_id: number }) => station.station_id)).toEqual([9101]);
      await request(app.getHttpServer()).delete('/api/stations/many')
        .send({ ids: [9101, 9999] }).expect(404);
      expect(await repository.findOneBy({ station_id: 9101 })).not.toBeNull();
      expect(await readFile(csvPath, 'utf8')).toContain('9101');
      await request(app.getHttpServer()).delete('/api/stations/many')
        .send({ ids: [9101, 9102] }).expect(200, { success: true, deleted: 2 });
      expect(await repository.findOneBy({ station_id: 9101 })).toBeNull();
      expect(await repository.findOneBy({ station_id: 9102 })).toBeNull();
      expect(await repository.findOneBy({ station_id: 9103 })).not.toBeNull();
      const csv = await readFile(csvPath, 'utf8');
      expect(csv).not.toContain('9101');
      expect(csv).not.toContain('9102');
      expect(csv).toContain('9103');
    } finally {
      await app.close();
    }
  });

  it('rolls back the database batch when the CSV cannot be read', async () => {
    const repository = database.getRepository(DhmHydrologyStation);
    await repository.save(repository.create([
      { station_id: 9201, station_name: 'First', is_active: true },
      { station_id: 9202, station_name: 'Second', is_active: true },
    ]));
    const csvPath = process.env.HYDROLOGY_STATIONS_CSV;
    process.env.HYDROLOGY_STATIONS_CSV = directory;
    let cached: string | null = null;
    const redis = {
      getStationConfigurations: async () => cached,
      setStationConfigurations: async (value: string) => { cached = value; },
      invalidateStationConfigurations: async () => { cached = null; },
    };
    const failingService = new StationService(new StationRepository(repository), redis as unknown as RedisStore);
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      await expect(failingService.deleteStations([9201, 9202])).rejects.toThrow();
      expect(await repository.findOneBy({ station_id: 9201 })).not.toBeNull();
      expect(await repository.findOneBy({ station_id: 9202 })).not.toBeNull();
    } finally {
      failingService.onModuleDestroy();
      log.mockRestore();
      if (csvPath === undefined) delete process.env.HYDROLOGY_STATIONS_CSV;
      else process.env.HYDROLOGY_STATIONS_CSV = csvPath;
    }
  });

  it('rejects unchanged station PATCH requests and accepts real changes', async () => {
    const repository = database.getRepository(DhmHydrologyStation);
    await repository.save(repository.create({
      station_id: 9010,
      station_name: 'Station',
      latitude: 27.7,
      longitude: 85.3,
      elevation: 1200,
      is_active: true,
      metadata_updated_at: new Date('2026-01-01T00:00:00.000Z'),
    }));
    let cached: string | null = null;
    const redis = {
      getStationConfigurations: async () => cached,
      setStationConfigurations: async (value: string) => { cached = value; },
      invalidateStationConfigurations: async () => { cached = null; },
    };
    const httpService = new StationService(new StationRepository(repository), redis as unknown as RedisStore);
    vi.spyOn(httpService, 'onModuleInit').mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      controllers: [StationManagementController],
      providers: [RolesGuard, { provide: StationService, useValue: httpService }],
    }).overrideGuard(AuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard).useValue({ canActivate: () => true })
      .compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const metadataResponse = await request(app.getHttpServer())
        .patch('/api/stations/9010')
        .send({ station_name: '  Station  ', elevation: 1200 })
        .expect(400);
      expect(metadataResponse.body.message).toBe('cannot be same as existing');
      const statusResponse = await request(app.getHttpServer())
        .patch('/api/stations/9010/status').send({ is_active: true }).expect(400);
      expect(statusResponse.body.message).toBe('cannot be same as existing');
      expect((await repository.findOneByOrFail({ station_id: 9010 })).metadata_updated_at)
        .toEqual(new Date('2026-01-01T00:00:00.000Z'));

      await request(app.getHttpServer()).patch('/api/stations/9010')
        .send({ station_name: 'Updated', elevation: 1200 }).expect(200);
      await request(app.getHttpServer()).patch('/api/stations/9010/status')
        .send({ is_active: false }).expect(200);
      await request(app.getHttpServer()).patch('/api/stations/9010/status')
        .send({ is_active: false }).expect(400);
      await request(app.getHttpServer()).patch('/api/stations/9999')
        .send({ station_name: 'Missing' }).expect(404);
      expect(await repository.findOneByOrFail({ station_id: 9010 }))
        .toMatchObject({ station_name: 'Updated', is_active: false });
    } finally {
      await app.close();
    }
  });
});
