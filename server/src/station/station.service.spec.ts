import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'csv-parse/sync';
import { Logger, ServiceUnavailableException, type MessageEvent } from '@nestjs/common';
import type { FindOperator, Repository } from 'typeorm';
import { DhmHydrologyStation } from '../database/entities/dhm_hydrology_station.entity.js';
import type { RedisStore } from '../config/redis.store.js';
import {
  StationService,
  parsePointTable,
  parseStationPage,
} from './station.service.js';
import { StationRepository } from './station.repository.js';

const ids = [5047, 5080, 260, 262, 85];
const stationPage = (id: number, district = 'Kathmandu') => {
  const data = {
    id,
    name: "Dhobi Khola at O'Brien",
    latitude: 27.7,
    longitude: 85.3,
    elevation: id === 260 ? null : 1316,
    district,
    description: 'Station, "main"',
  };
  return `<script>var river = ${JSON.stringify(JSON.stringify(data))};</script>
    <form id="SeriesId_Data">
      <input name="csrf_test_name" value="test-token">
      <input name="date" value="2026-01-01">
      <input name="seriesid" value="${id}">
      <select name="period"><option value="1">Point</option></select>
    </form>`;
};
const pointTable = (value: string, heading = 'Point') =>
  `<table id="tablegeneral"><thead><tr><th>Date</th><th>${heading}</th></tr></thead>
  <tbody><tr><td>Tue, Jan 01, 2026 ,02:10</td><td>${value}</td></tr><tr><td>Older</td><td>99</td></tr></tbody></table>`;

function createRepository(initial: Partial<DhmHydrologyStation>[] = []) {
  const records = new Map<number, Partial<DhmHydrologyStation>>();
  for (const record of initial) {
    if (record.station_id !== undefined) records.set(record.station_id, record);
  }
  let nextId = 1;
  const commitTransaction = vi.fn(async () => {});
  const repository = {
    find: vi.fn(async () => [...records.values()]),
    create: vi.fn((record: Partial<DhmHydrologyStation>) => ({
      id: nextId++,
      created_at: new Date('2026-01-01T00:00:00.000Z'),
      elevation: null,
      ...record,
    })),
    save: vi.fn(async (
      value: Partial<DhmHydrologyStation> | Partial<DhmHydrologyStation>[],
    ) => {
      const saved = Array.isArray(value) ? value : [value];
      for (const record of saved) {
        if (record.station_id !== undefined) records.set(record.station_id, record);
      }
      return Array.isArray(value) ? saved : saved[0];
    }),
    update: vi.fn(async (
      criteria: { station_id: number },
      changes: Partial<DhmHydrologyStation>,
    ) => {
      const record = records.get(criteria.station_id);
      if (record) Object.assign(record, changes);
      return { affected: record ? 1 : 0 };
    }),
    findOneBy: vi.fn(async (criteria: { station_id: number }) => records.get(criteria.station_id) ?? null),
    delete: vi.fn(async (criteria: { station_id: number }) => ({
      affected: records.delete(criteria.station_id) ? 1 : 0,
    })),
    manager: {
      transaction: vi.fn(async (action: (manager: {
        getRepository: () => { delete: (criteria: { station_id: FindOperator<number> }) => Promise<{ affected: number }> };
      }) => Promise<void>) => {
        const before = new Map(records);
        try {
          await action({ getRepository: () => ({
            delete: async ({ station_id }) => {
              let affected = 0;
              for (const id of station_id.value as number[]) {
                if (records.delete(id)) affected++;
              }
              return { affected };
            },
          }) });
          await commitTransaction();
        } catch (error) {
          records.clear();
          for (const [id, record] of before) records.set(id, record);
          throw error;
        }
      }),
    },
    commitTransaction,
    records,
  };
  return repository;
}

function storedStation(
  stationId: number,
  district = 'Stored District',
): Partial<DhmHydrologyStation> {
  return {
    id: stationId,
    station_id: stationId,
    station_name: 'Stored Station',
    river_name: 'Stored River',
    latitude: 27.7,
    longitude: 85.3,
    elevation: null,
    district,
    description: 'Stored description',
    is_active: true,
    metadata_updated_at: new Date('2026-01-01T00:00:00.000Z'),
    created_at: new Date('2026-01-01T00:00:00.000Z'),
  };
}

function stationService(repository: ReturnType<typeof createRepository>) {
  let cached: string | null = null;
  const redis = {
    getStationConfigurations: vi.fn(async () => cached),
    setStationConfigurations: vi.fn(async (value: string) => { cached = value; }),
    invalidateStationConfigurations: vi.fn(async () => { cached = null; }),
  };
  return new StationService(
    new StationRepository(repository as unknown as Repository<DhmHydrologyStation>),
    redis as unknown as RedisStore,
  );
}

describe('hydrology stations', () => {
  let directory: string;
  const previousCsv = process.env.HYDROLOGY_STATIONS_CSV;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hydrology-stations-'));
    process.env.HYDROLOGY_STATIONS_CSV = join(directory, 'stations.csv');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    try {
      await unlink(join(directory, 'stations.csv'));
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    await rmdir(directory);
    if (previousCsv === undefined) delete process.env.HYDROLOGY_STATIONS_CSV;
    else process.env.HYDROLOGY_STATIONS_CSV = previousCsv;
  });

  it('filters station status before sorting and paginating, including empty pages', async () => {
    const repository = createRepository([
      storedStation(9003),
      { ...storedStation(9002), is_active: false },
      storedStation(9001),
    ]);
    const service = stationService(repository);
    await expect(service.listStationConfigurationsByStatusPage({ page: 2, limit: 1 }, true))
      .resolves.toMatchObject({
        stations: [{ station_id: 9003, is_active: true }],
        page: 2, limit: 1, total: 2, totalPages: 2,
      });
    await expect(service.listStationConfigurationsByStatusPage({ page: 1, limit: 10 }, false))
      .resolves.toMatchObject({
        stations: [{ station_id: 9002, is_active: false }],
        total: 1, totalPages: 1,
      });
    await expect(service.listStationConfigurationsByStatusPage({ page: 3, limit: 1 }, true))
      .resolves.toMatchObject({ stations: [], total: 2, totalPages: 2 });
    await service.setStationStatus(9002, { is_active: true });
    await expect(service.listStationConfigurationsByStatusPage({ page: 1, limit: 10 }, false))
      .resolves.toEqual({ stations: [], page: 1, limit: 10, total: 0, totalPages: 0 });
    service.onModuleDestroy();
  });

  it('paginates active and inactive station configurations with river-bed elevation', async () => {
    const repository = createRepository([
      { ...storedStation(30), elevation: null },
      { ...storedStation(10), elevation: 1200 },
      { ...storedStation(20), elevation: 0, is_active: false },
    ]);
    const service = stationService(repository);

    expect(await service.listStationConfigurationsPage({ page: 1, limit: 2 })).toEqual({
      stations: [
        expect.objectContaining({ station_id: 10, elevation: 1200, river_bed_elevation: 1200 }),
        expect.objectContaining({ station_id: 20, is_active: false, river_bed_elevation: 0 }),
      ],
      page: 1, limit: 2, total: 3, totalPages: 2,
    });
    expect(await service.listStationConfigurationsPage({ page: 2, limit: 2 })).toEqual({
      stations: [expect.objectContaining({ station_id: 30, river_bed_elevation: null })],
      page: 2, limit: 2, total: 3, totalPages: 2,
    });
    expect(await service.listStationConfigurationsPage({ page: 3, limit: 2 })).toEqual({
      stations: [], page: 3, limit: 2, total: 3, totalPages: 2,
    });
    service.onModuleDestroy();
  });

  it('returns an empty pagination result when there are no stations', async () => {
    const service = stationService(createRepository());
    expect(await service.listStationConfigurationsPage({ page: 1, limit: 10 })).toEqual({
      stations: [], page: 1, limit: 10, total: 0, totalPages: 0,
    });
    service.onModuleDestroy();
  });

  it('searches names case-insensitively and matches station IDs exactly before pagination', async () => {
    const repository = createRepository([
      { ...storedStation(10), station_name: 'Upper River' },
      { ...storedStation(20), station_name: 'Lower river', is_active: false },
      { ...storedStation(101), station_name: 'Other' },
    ]);
    const service = stationService(repository);
    expect(await service.searchStationConfigurationsPage({ page: 2, limit: 1 }, 'RIVER')).toMatchObject({
      stations: [{ station_id: 20, is_active: false }], page: 2, total: 2, totalPages: 2,
    });
    expect(await service.searchStationConfigurationsPage({ page: 1, limit: 10 }, '10')).toMatchObject({
      stations: [{ station_id: 10 }], total: 1,
    });
    expect(await service.searchStationConfigurationsPage({ page: 1, limit: 10 }, 'missing')).toMatchObject({
      stations: [], total: 0, totalPages: 0,
    });
    service.onModuleDestroy();
  });

  it('rolls back bulk deletion on missing stations and commit failure, including CSV rows', async () => {
    const repository = createRepository([storedStation(5047), storedStation(5080), storedStation(260)]);
    const service = stationService(repository);
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,latitude,longitude',
      '5047,5047,First,27.7,85.3',
      '5080,5080,Second,27.7,85.3',
      '260,260,Other,27.7,85.3',
    ].join('\n'));

    await expect(service.deleteStations([5047, 9999])).rejects.toThrow('One or more stations were not found.');
    expect([...repository.records.keys()]).toEqual([5047, 5080, 260]);
    repository.commitTransaction.mockRejectedValueOnce(new Error('Commit failed'));
    await expect(service.deleteStations([5047, 5080])).rejects.toThrow('Commit failed');
    expect([...repository.records.keys()]).toEqual([5047, 5080, 260]);
    expect((await service.listStationConfigurations()).map(station => station.station_id)).toEqual([260, 5047, 5080]);
    expect((parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[])
      .map(row => row.station_id)).toEqual(['260', '5047', '5080']);
    expect(await service.deleteStations([5047, 5080])).toEqual({ success: true, deleted: 2 });
    expect([...repository.records.keys()]).toEqual([260]);
    expect((await service.listStationConfigurations()).map(station => station.station_id)).toEqual([260]);
    expect((parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[])
      .map(row => row.station_id)).toEqual(['260']);
    service.onModuleDestroy();
  });

  it('rolls back the entire batch if its CSV cannot be read', async () => {
    process.env.HYDROLOGY_STATIONS_CSV = directory;
    const repository = createRepository([storedStation(5047), storedStation(5080)]);
    const service = stationService(repository);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await expect(service.deleteStations([5047, 5080])).rejects.toThrow();
    expect([...repository.records.keys()]).toEqual([5047, 5080]);
    expect((await service.listStationConfigurations()).map(station => station.station_id)).toEqual([5047, 5080]);
    service.onModuleDestroy();
  });

  it('reports a bulk cache failure explicitly after the stations were deleted', async () => {
    let cached: string | null = null;
    let failWrites = false;
    const redis = {
      getStationConfigurations: vi.fn(async () => cached),
      setStationConfigurations: vi.fn(async (value: string) => {
        if (failWrites) throw new Error('Redis write failed');
        cached = value;
      }),
      invalidateStationConfigurations: vi.fn(async () => { throw new Error('Redis invalidation failed'); }),
    };
    const repository = createRepository([storedStation(5047), storedStation(5080)]);
    const service = new StationService(
      new StationRepository(repository as unknown as Repository<DhmHydrologyStation>),
      redis as unknown as RedisStore,
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await service.listStationConfigurations();
    failWrites = true;
    await expect(service.deleteStations([5047, 5080]))
      .rejects.toThrow('Stations were deleted, but the station cache could not be synchronized.');
    expect(repository.records.size).toBe(0);
    service.onModuleDestroy();
  });

  it('extracts and validates structured metadata without executing page scripts', () => {
    expect(parseStationPage(stationPage(260), 260, '2026-01-01T00:00:00.000Z'))
      .toMatchObject({
        station_name: "Dhobi Khola at O'Brien",
        river_name: 'Dhobi Khola',
        latitude: 27.7,
        longitude: 85.3,
        elevation: null,
        district: 'Kathmandu',
        description: 'Station, "main"',
      });
    expect(() => parseStationPage(stationPage(260), 262, '2026-01-01T00:00:00.000Z')).toThrow();
    expect(() => parseStationPage(
      stationPage(260).replace('27.7', '280'),
      260,
      '2026-01-01T00:00:00.000Z',
    )).toThrow();
    expect(() => parseStationPage(
      '<script>var river = alert(1)</script>',
      260,
      '2026-01-01T00:00:00.000Z',
    )).toThrow();
    expect(() => parseStationPage('no station', 260, '2026-01-01T00:00:00.000Z')).toThrow();
  });

  it('reads the newest observation row, including zero and missing observations', () => {
    expect(parsePointTable(pointTable('0'))).toEqual({
      elevation: null,
      point_value: 0,
      point_observed_at: 'Tue, Jan 01, 2026 ,02:10',
    });
    expect(parsePointTable(pointTable('0', 'Elevation'))).toEqual({
      elevation: 0,
      point_value: null,
      point_observed_at: 'Tue, Jan 01, 2026 ,02:10',
    });
    expect(parsePointTable(
      '<table id="tablegeneral"><thead><tr><th>Date</th><th>Point</th></tr></thead><tbody></tbody></table>',
    )).toEqual({ elevation: null, point_value: null, point_observed_at: null });
    expect(() => parsePointTable(pointTable('invalid'))).toThrow();
    expect(() => parsePointTable(pointTable('1', 'Unknown'))).toThrow();
    expect(() => parsePointTable('<table><tr><td>0.63</td></tr></table>')).toThrow();
  });

  it('fetches observations dynamically without saving observations or metadata to PostgreSQL', async () => {
    let failedObservation = false;
    let failAll = false;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      if (init?.method === 'POST') {
        const body = init.body as URLSearchParams;
        expect(body.get('period')).toBe('1');
        expect(new Headers(init.headers).get('cookie')).toContain('csrf_cookie_name=test');
        if (failedObservation && body.get('seriesid') === '260') return new Response('', { status: 503 });
        return Response.json({
          status: 'success',
          data: { table: pointTable(body.get('seriesid') === '260' ? '0' : '1.23') },
        });
      }
      const id = Number(address.split('/').pop());
      if (failAll) return new Response('unavailable', { status: 503 });
      return new Response(stationPage(id), {
        headers: { 'Set-Cookie': 'csrf_cookie_name=test; Path=/' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const repository = createRepository(ids.map(id => storedStation(id)));
    const service = stationService(repository);

    await service.refresh();
    let snapshot = await service.getStations();
    expect(snapshot.stations.map(station => station.id)).toEqual([...ids].sort((a, b) => a - b));
    expect(snapshot.stations.find(station => station.id === 260))
      .toMatchObject({ point_value: 0, point_observed_at: expect.any(String) });
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();

    failedObservation = true;
    await service.refresh();
    snapshot = await service.getStations();
    expect(snapshot.failed_station_ids).toEqual([260]);
    expect(snapshot.stations.find(station => station.id === 260))
      .toMatchObject({ district: 'Stored District', point_value: 0 });
    expect(snapshot.stations.find(station => station.id === 5047))
      .toMatchObject({ district: 'Stored District', point_value: 1.23 });
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
    const csv = await readFile(join(directory, 'stations.csv'), 'utf8');
    expect(csv).toContain('station_id,station_name');
    expect(csv).toContain('5047,5047,Stored Station');
    expect(csv).toContain('260,260,Stored Station');

    failAll = true;
    await service.refresh();
    snapshot = await service.getStations();
    expect(snapshot.failed_station_ids).toEqual([...ids].sort((a, b) => a - b));
    expect(snapshot.stations).toHaveLength(5);
    service.onModuleDestroy();
  });

  it('falls back to PostgreSQL on Redis outages and coalesces concurrent cache misses', async () => {
    const repository = createRepository([storedStation(5047)]);
    const redis = {
      getStationConfigurations: vi.fn(async () => { throw new Error('Redis offline'); }),
      setStationConfigurations: vi.fn(async () => { throw new Error('Redis offline'); }),
      invalidateStationConfigurations: vi.fn(async () => { throw new Error('Redis offline'); }),
    };
    const service = new StationService(
      new StationRepository(repository as unknown as Repository<DhmHydrologyStation>),
      redis as unknown as RedisStore,
    );
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const [first, second] = await Promise.all([
      service.listStationConfigurations(),
      service.listStationConfigurations(),
    ]);

    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
    expect(repository.find).toHaveBeenCalledOnce();
    service.onModuleDestroy();
  });

  it('reloads old cached station configurations without elevation from PostgreSQL', async () => {
    const stored = { ...storedStation(5047), elevation: 1200 };
    const { elevation: _elevation, ...oldConfiguration } = stored;
    const repository = createRepository([stored]);
    const redis = {
      getStationConfigurations: vi.fn(async () => JSON.stringify([oldConfiguration])),
      setStationConfigurations: vi.fn(async () => undefined),
      invalidateStationConfigurations: vi.fn(async () => undefined),
    };
    const service = new StationService(
      new StationRepository(repository as unknown as Repository<DhmHydrologyStation>),
      redis as unknown as RedisStore,
    );
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(await service.listStationConfigurations()).toEqual([
      expect.objectContaining({ station_id: 5047, elevation: 1200 }),
    ]);
    expect(repository.find).toHaveBeenCalledOnce();
    expect(redis.setStationConfigurations).toHaveBeenCalledOnce();
    service.onModuleDestroy();
  });

  it('imports legacy CSV metadata without treating observation elevation as base elevation', async () => {
    const repository = createRepository();
    const service = stationService(repository);
    await writeFile(join(directory, 'stations.csv'), [
      'id,station_id,station_name,river_name,latitude,longitude,elevation,point_value,point_observed_at,district,description,is_active,metadata_updated_at,fetched_at,created_at',
      '5047,5047,Legacy Station,Legacy River,27.7,85.3,1316,1316.43,Observation time,Kathmandu,Legacy description,true,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z',
    ].join('\n'));

    const configurations = await service.listStationConfigurations();
    const snapshot = await service.getStations();

    expect(configurations).toHaveLength(1);
    expect(configurations[0]).toMatchObject({
      station_id: 5047,
      station_name: 'Legacy Station',
      latitude: 27.7,
      longitude: 85.3,
    });
    expect(repository.records.get(5047)).not.toHaveProperty('point_value');
    expect(repository.records.get(5047)?.elevation).toBeNull();
    expect(snapshot.stations[0]).toMatchObject({
      id: 5047,
      elevation: null,
      point_value: 1316.43,
      point_observed_at: 'Observation time',
    });
    service.onModuleDestroy();
  });

  it('imports river-bed elevation from its dedicated CSV column', async () => {
    const repository = createRepository();
    const service = stationService(repository);
    await writeFile(join(directory, 'stations.csv'), [
      'id,station_id,station_name,latitude,longitude,river_bed_elevation,elevation,point_value,point_observed_at',
      '5047,5047,Station,27.7,85.3,0,1316,,Observation time',
    ].join('\n'));

    await service.listStationConfigurations();
    expect(repository.records.get(5047)?.elevation).toBe(0);
    expect((await service.getStations()).stations[0]).toMatchObject({
      elevation: 1316,
      point_value: null,
    });
    service.onModuleDestroy();
  });

  it('retries intermittent empty DHM metadata and server errors before inserting a station', async () => {
    const repository = createRepository();
    const service = stationService(repository);
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response("<script>var river = '[]';</script>"))
      .mockResolvedValueOnce(new Response('Temporarily unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response(stationPage(9001)));
    vi.stubGlobal('fetch', fetch);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await expect(service.addNewStation({ station_id: 9001 })).resolves.toMatchObject({
      station_id: 9001, station_name: "Dhobi Khola at O'Brien",
    });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(repository.save).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Station metadata does not match'));
    service.onModuleDestroy();
  });

  it('retries network failures when retrieving DHM metadata', async () => {
    const repository = createRepository();
    const service = stationService(repository);
    const fetch = vi.fn()
      .mockRejectedValueOnce(new Error('Connection reset'))
      .mockResolvedValueOnce(new Response(stationPage(9001)));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await expect(service.addNewStation({ station_id: 9001 })).resolves.toMatchObject({ station_id: 9001 });
    expect(fetch).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });

  it('does not insert invalid metadata after exhausting three attempts', async () => {
    const repository = createRepository();
    const service = stationService(repository);
    const fetch = vi.fn(async () => new Response(stationPage(9002)));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await expect(service.addNewStation({ station_id: 9001 })).rejects.toMatchObject({
      status: 502, cause: expect.objectContaining({ message: 'Station metadata does not match the requested station.' }),
    });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(repository.save).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it.each([404, 403])('does not retry a DHM HTTP %i response or insert a station', async (status) => {
    const repository = createRepository();
    const service = stationService(repository);
    const fetch = vi.fn(async () => new Response('Unavailable', { status }));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await expect(service.addNewStation({ station_id: 9001 })).rejects.toMatchObject({
      status: status === 404 ? 404 : 503,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(repository.save).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it('allows admins to set elevation on creation and update it without changing observations', async () => {
    const repository = createRepository([storedStation(5047)]);
    const service = stationService(repository);
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,river_name,latitude,longitude,elevation,point_value,point_observed_at,district,description,is_active,metadata_updated_at,fetched_at,created_at',
      '5047,5047,Old station,Old river,27.7,85.3,123.4,9.8,Old observation time,District,Old description,true,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z',
    ].join('\n'));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stationPage(9001))));
    await service.listStationConfigurations();
    const events: MessageEvent[] = [];
    const subscription = service.streamStations().subscribe(event => events.push(event));
    await vi.waitFor(() => expect(events).toHaveLength(1));

    expect(await service.addNewStation({ station_id: 9001, elevation: 0 }))
      .toMatchObject({ station_id: 9001, elevation: 0 });
    expect(repository.records.get(9001)?.elevation).toBe(0);
    expect((await service.getStations()).stations.find(station => station.id === 9001))
      .toMatchObject({ elevation: null });
    expect(await service.updateStation(5047, { elevation: 1500.25 }))
      .toMatchObject({ elevation: 1500.25 });
    expect(repository.records.get(5047)?.elevation).toBe(1500.25);
    expect((await service.listStationConfigurations()).find(station => station.station_id === 5047))
      .toMatchObject({ elevation: 1500.25 });
    expect((await service.getStations()).stations.find(station => station.id === 5047))
      .toMatchObject({ elevation: null, point_value: 9.8, point_observed_at: 'Old observation time' });
    expect(events.at(-1)).toMatchObject({
      type: 'stations',
      data: { stations: expect.arrayContaining([expect.objectContaining({ id: 5047, elevation: null, point_value: 9.8 })]) },
    });
    expect(await readFile(csvPath, 'utf8')).toContain('123.4,9.8,Old observation time');
    const rows = parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows[0]).toMatchObject({ river_bed_elevation: '1500.25', elevation: '123.4', point_value: '9.8' });

    subscription.unsubscribe();
    service.onModuleDestroy();
  });

  it('stores the DHM observation type separately from base elevation across refreshes', async () => {
    let heading = 'Point';
    let value = '0';
    let noData = false;
    let fail = false;
    vi.stubGlobal('fetch', vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        if (fail) return new Response('', { status: 503 });
        if (noData) {
          return Response.json({
            status: 'success',
            data: { table: `<table id="tablegeneral"><thead><tr><th>Date</th><th>${heading}</th></tr></thead><tbody></tbody></table>` },
          });
        }
        return Response.json({ status: 'success', data: { table: pointTable(value, heading) } });
      }
      return new Response(stationPage(5047), {
        headers: { 'Set-Cookie': 'csrf_cookie_name=test; Path=/' },
      });
    }));
    const repository = createRepository([{ ...storedStation(5047), elevation: 1500 }]);
    const service = stationService(repository);
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,latitude,longitude,elevation,point_value,point_observed_at',
      '5047,5047,Station,27.7,85.3,123.4,9.8,Old observation time',
    ].join('\n'));

    await service.refresh();
    let snapshot = await service.getStations();
    let rows = parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows[0]).toMatchObject({ river_bed_elevation: '1500', elevation: '', point_value: '0', point_observed_at: 'Tue, Jan 01, 2026 ,02:10' });
    expect(snapshot.stations[0]).toMatchObject({ elevation: null, point_value: 0 });

    heading = 'Elevation';
    value = '123.5';
    await service.refresh();
    snapshot = await service.getStations();
    rows = parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows[0]).toMatchObject({ river_bed_elevation: '1500', elevation: '123.5', point_value: '', point_observed_at: 'Tue, Jan 01, 2026 ,02:10' });
    expect(snapshot.stations[0]).toMatchObject({ elevation: 123.5, point_value: null });

    const restarted = stationService(repository);
    expect((await restarted.getStations()).stations[0]).toMatchObject({ elevation: 123.5, point_value: null });
    restarted.onModuleDestroy();

    noData = true;
    await service.refresh();
    expect((await service.getStations()).stations[0]).toMatchObject({ elevation: 123.5, point_value: null });
    noData = false;
    fail = true;
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await service.refresh();
    expect((await service.getStations()).stations[0]).toMatchObject({ elevation: 123.5, point_value: null });
    fail = false;

    await service.updateStation(5047, { elevation: 1600 });
    rows = parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows[0]).toMatchObject({ river_bed_elevation: '1600', elevation: '123.5', point_value: '' });
    expect(repository.records.get(5047)?.elevation).toBe(1600);
    expect((await service.getStations()).stations[0]).toMatchObject({ elevation: 123.5, point_value: null });

    heading = 'Point';
    value = '2.5';
    await service.refresh();
    rows = parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows[0]).toMatchObject({ river_bed_elevation: '1600', elevation: '', point_value: '2.5' });
    expect((await service.getStations()).stations[0]).toMatchObject({ elevation: null, point_value: 2.5 });
    service.onModuleDestroy();
  });

  it('includes river-bed elevation when creating a CSV row from an observation', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Response.json({ status: 'success', data: { table: pointTable('2.5') } });
      }
      return new Response(stationPage(5047), {
        headers: { 'Set-Cookie': 'csrf_cookie_name=test; Path=/' },
      });
    }));
    const repository = createRepository([{ ...storedStation(5047), elevation: 0 }]);
    const service = stationService(repository);

    await service.refresh();
    const rows = parse(await readFile(join(directory, 'stations.csv'), 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows[0]).toMatchObject({ river_bed_elevation: '0', elevation: '', point_value: '2.5' });
    service.onModuleDestroy();
  });

  it('rejects unchanged station metadata but accepts a partial change', async () => {
    const repository = createRepository([{ ...storedStation(5047), elevation: 0, district: null }]);
    const service = stationService(repository);

    await expect(service.updateStation(5047, {
      station_name: '  Stored Station  ', elevation: 0, district: null,
    })).rejects.toMatchObject({ status: 400, message: 'cannot be same as existing' });
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.records.get(5047)?.metadata_updated_at).toEqual(new Date('2026-01-01T00:00:00.000Z'));

    expect(await service.updateStation(5047, {
      station_name: 'Updated Station', elevation: 0, district: null,
    })).toMatchObject({ station_name: 'Updated Station', elevation: 0, district: null });
    expect(repository.update).toHaveBeenCalledOnce();
    await expect(service.updateStation(9999, { elevation: 0 })).rejects.toMatchObject({ status: 404 });
    service.onModuleDestroy();
  });

  it('rejects unchanged station status and allows actual status changes', async () => {
    const repository = createRepository([storedStation(5047)]);
    const service = stationService(repository);

    await expect(service.setStationStatus(5047, { is_active: true }))
      .rejects.toMatchObject({ status: 400, message: 'cannot be same as existing' });
    expect(repository.update).not.toHaveBeenCalled();
    expect(await service.setStationStatus(5047, { is_active: false }))
      .toEqual({ station_id: 5047, is_active: false });
    await expect(service.setStationStatus(5047, { is_active: false }))
      .rejects.toMatchObject({ status: 400, message: 'cannot be same as existing' });
    expect(await service.setStationStatus(5047, { is_active: true }))
      .toEqual({ station_id: 5047, is_active: true });
    await expect(service.setStationStatus(9999, { is_active: true })).rejects.toMatchObject({ status: 404 });
    service.onModuleDestroy();
  });

  it('supports station administration and updates the CSV and cached active snapshot', async () => {
    const repository = createRepository(ids.map(id => storedStation(id)));
    const service = stationService(repository);
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,river_name,latitude,longitude,elevation,point_value,point_observed_at,district,description,is_active,metadata_updated_at,fetched_at,created_at',
      '5047,5047,Old station,Old river,27.7,85.3,123.4,9.8,Old observation time,District,Old description,true,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z',
      '5080,5080,Other station,Other river,27.7,85.3,,5.1,Observation time,District,Description,true,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z,2026-01-01T00:00:00.000Z',
    ].join('\n'));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stationPage(9001))));
    await service.listStationConfigurations();
    const added = await service.addNewStation({ station_id: 9001 });
    expect(added).toMatchObject({ station_id: 9001, station_name: "Dhobi Khola at O'Brien" });
    expect(repository.records.get(9001)).not.toHaveProperty('point_value');
    expect(repository.records.get(9001)).not.toHaveProperty('point_observed_at');
    expect((await service.listStationConfigurations())).toHaveLength(6);
    expect((await service.getStations()).expected_station_count).toBe(6);
    expect(await service.updateStation(9001, {
      station_name: 'Renamed Station',
      description: 'Updated description',
    })).toMatchObject({ station_name: 'Renamed Station', description: 'Updated description' });
    expect(repository.records.get(9001)?.metadata_updated_at).toBeInstanceOf(Date);
    await service.updateStation(5047, { description: 'Updated description', latitude: 27.8 });
    await service.setStationStatus(9001, { is_active: false });
    expect((await service.getStations()).expected_station_count).toBe(5);
    await service.setStationStatus(9001, { is_active: true });
    expect((await service.getStations()).expected_station_count).toBe(6);
    await service.deleteStation(9001);
    expect((await service.getStations()).expected_station_count).toBe(5);
    expect((await service.listStationConfigurations()).find(config => config.station_id === 9001))
      .toBeUndefined();
    await service.deleteStation(5047);
    expect(repository.records.has(5047)).toBe(false);
    expect((await service.getStations()).expected_station_count).toBe(4);
    const csv = await readFile(csvPath, 'utf8');
    expect(csv).not.toContain('9001');
    expect(csv).not.toContain('5047');
    expect(csv).toContain('5080,5080,Other station');
    service.onModuleDestroy();
  });

  it('does not restore a deleted station when an in-flight refresh completes', async () => {
    let release!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Response.json({ status: 'success', data: { table: pointTable('2.5') } });
      }
      const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      const id = Number(address.split('/').pop());
      if (id === 5047) {
        markStarted();
        await blocked;
      }
      return new Response(stationPage(id), {
        headers: { 'Set-Cookie': 'csrf_cookie_name=test; Path=/' },
      });
    }));
    const repository = createRepository([storedStation(5047), storedStation(5080)]);
    const service = stationService(repository);
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,latitude,longitude,point_value,point_observed_at',
      '5047,5047,Station,27.7,85.3,1,Old time',
      '5080,5080,Other station,27.7,85.3,2,Old time',
    ].join('\n'));

    const refreshing = service.refresh();
    await started;
    expect(await service.deleteStation(5047)).toEqual({ success: true });
    await expect(service.deleteStation(5047)).rejects.toThrow('Station not found.');
    release();
    await refreshing;

    expect(repository.records.has(5047)).toBe(false);
    expect((await service.listStationConfigurations()).map(station => station.station_id)).toEqual([5080]);
    expect((await service.getStations()).stations.map(station => station.id)).toEqual([5080]);
    const rows = parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows.map(row => row.station_id)).toEqual(['5080']);
    service.onModuleDestroy();
  });

  it('does not reimport the last deleted station and permits adding it again', async () => {
    const repository = createRepository([storedStation(5047)]);
    const service = stationService(repository);
    await writeFile(join(directory, 'stations.csv'), [
      'id,station_id,station_name,latitude,longitude,point_value,point_observed_at',
      '5047,5047,Station,27.7,85.3,1,Old time',
    ].join('\n'));

    await service.deleteStation(5047);
    const restarted = stationService(repository);
    expect(await restarted.listStationConfigurations()).toEqual([]);
    restarted.onModuleDestroy();

    vi.stubGlobal('fetch', vi.fn(async () => new Response(stationPage(5047))));
    await service.addNewStation({ station_id: 5047 });
    expect((await service.getStations()).stations.map(station => station.id)).toEqual([5047]);
    service.onModuleDestroy();
  });

  it('restores the CSV row if the database deletion fails', async () => {
    const repository = createRepository([storedStation(5047)]);
    repository.delete.mockRejectedValueOnce(new Error('Database unavailable'));
    const service = stationService(repository);
    const csvPath = join(directory, 'stations.csv');
    await writeFile(csvPath, [
      'id,station_id,station_name,latitude,longitude,point_value,point_observed_at',
      '5047,5047,Station,27.7,85.3,1,Old time',
    ].join('\n'));

    await expect(service.deleteStation(5047)).rejects.toThrow('Database unavailable');
    expect(repository.records.has(5047)).toBe(true);
    const rows = parse(await readFile(csvPath, 'utf8'), { columns: true }) as Record<string, string>[];
    expect(rows[0]).toMatchObject({ station_id: '5047', point_value: '1' });
    expect((await service.getStations()).stations[0].id).toBe(5047);
    service.onModuleDestroy();
  });

  it('does not delete the database record when the CSV cannot be read', async () => {
    process.env.HYDROLOGY_STATIONS_CSV = directory;
    const repository = createRepository([storedStation(5047)]);
    const service = stationService(repository);
    await expect(service.deleteStation(5047)).rejects.toThrow();
    expect(repository.delete).not.toHaveBeenCalled();
    expect(repository.records.has(5047)).toBe(true);
    service.onModuleDestroy();
  });

  it('reports a cache failure rather than claiming deletion was fully synchronized', async () => {
    let cached: string | null = null;
    let failWrites = false;
    const redis = {
      getStationConfigurations: vi.fn(async () => cached),
      setStationConfigurations: vi.fn(async (value: string) => {
        if (failWrites) throw new Error('Redis write failed');
        cached = value;
      }),
      invalidateStationConfigurations: vi.fn(async () => { throw new Error('Redis invalidation failed'); }),
    };
    const repository = createRepository([storedStation(5047), storedStation(5080)]);
    const service = new StationService(
      new StationRepository(repository as unknown as Repository<DhmHydrologyStation>),
      redis as unknown as RedisStore,
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await service.listStationConfigurations();
    failWrites = true;

    await expect(service.deleteStation(5047)).rejects.toThrow('Redis invalidation failed');
    expect(repository.records.has(5047)).toBe(false);
    expect((await service.getStations()).stations.map(station => station.id)).toEqual([5080]);
    service.onModuleDestroy();
  });

  it('uses cached active configurations for monitoring without querying PostgreSQL each cycle', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      if (init?.method === 'POST') {
        return Response.json({ status: 'success', data: { table: pointTable('2.1') } });
      }
      return new Response(stationPage(Number(address.split('/').pop()), 'New DHM Metadata'), {
        headers: { 'Set-Cookie': 'csrf_cookie_name=test; Path=/' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const repository = createRepository([
      storedStation(5047),
      { ...storedStation(5080), is_active: false },
    ]);
    const service = stationService(repository);
    const interval = vi.spyOn(globalThis, 'setInterval');

    await service.onModuleInit();
    await vi.waitFor(async () => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(repository.find).toHaveBeenCalledOnce();
    let snapshot = await service.getStations();
    expect(snapshot.expected_station_count).toBe(1);
    expect(snapshot.stations).toHaveLength(1);
    expect(snapshot.stations.find(station => station.id === 5047))
      .toMatchObject({ district: 'Stored District', station_name: 'Stored Station' });
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/5080'))).toBe(false);
    await service.refresh();
    snapshot = await service.getStations();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(repository.find).toHaveBeenCalledOnce();
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
    expect(interval).toHaveBeenCalledWith(expect.any(Function), 11 * 60 * 1000);
    service.onModuleDestroy();
  });

  it('does not fetch observations for inactive stations', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Response.json({ status: 'success', data: { table: pointTable('1.23') } });
      }
      const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      const id = Number(address.split('/').pop());
      return new Response(stationPage(id), {
        headers: { 'Set-Cookie': 'csrf_cookie_name=test; Path=/' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const repository = createRepository([{ ...storedStation(5047), is_active: false }]);
    const service = stationService(repository);

    await service.refresh();
    await expect(service.getStations()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it('sends snapshots to new SSE clients and broadcasts refreshes', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Response.json({ status: 'success', data: { table: pointTable('2.5') } });
      }
      const address = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      return new Response(stationPage(Number(address.split('/').pop())), {
        headers: { 'Set-Cookie': 'csrf_cookie_name=test; Path=/' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const repository = createRepository(ids.map(id => storedStation(id)));
    const service = stationService(repository);
    await service.getStations();
    const first: MessageEvent[] = [];
    const second: MessageEvent[] = [];
    const subscription = service.streamStations().subscribe(event => first.push(event));
    await vi.waitFor(() => expect(first[0]).toMatchObject({
      type: 'stations',
      data: { stations: expect.any(Array) },
    }));
    await service.refresh();
    expect(first.at(-1)).toEqual({ type: 'stations', data: await service.getStations() });
    const other = service.streamStations().subscribe(event => second.push(event));
    await vi.waitFor(() => expect(second[0]).toEqual(first.at(-1)));
    expect(fetchMock).toHaveBeenCalledTimes(10);
    subscription.unsubscribe();
    await service.refresh();
    expect(first).toHaveLength(2);
    expect(second).toHaveLength(2);
    other.unsubscribe();
    service.onModuleDestroy();
  });

  it('sends heartbeats and cleans up SSE subscribers on disconnect and shutdown', async () => {
    const repository = createRepository();
    repository.records.set(5047, storedStation(5047));
    const service = stationService(repository);
    await service.getStations();
    const events: MessageEvent[] = [];
    vi.useFakeTimers();
    try {
      const subscription = service.streamStations().subscribe(event => events.push(event));
      vi.advanceTimersByTime(25_000);
      expect(events.at(-1)?.type).toBe('heartbeat');
      subscription.unsubscribe();
      expect(vi.getTimerCount()).toBe(0);
      const active = service.streamStations().subscribe();
      service.onModuleDestroy();
      expect(active.closed).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      service.onModuleDestroy();
    }
  });
});
