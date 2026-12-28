import { DataSource } from 'typeorm';
import { DhmHydrologyStation } from '../src/database/entities/dhm_hydrology_station.entity.js';
import { CreateDhmHydrologyStations1798351800000 } from '../src/database/migrations/1798351800000-create-dhm-hydrology-stations.js';
import { RemoveHydrologyObservationsFromStations1798352400000 } from '../src/database/migrations/1798352400000-remove-hydrology-observations-from-stations.js';
import { createTestDatabase, closeTestDatabase } from './postgres.js';

describe('DHM station persistence', () => {
  let database: DataSource;

  beforeAll(async () => {
    database = await createTestDatabase([
      CreateDhmHydrologyStations1798351800000,
      RemoveHydrologyObservationsFromStations1798352400000,
    ]);
  });

  afterAll(async () => {
    if (database) await closeTestDatabase(database);
  });

  it('persists station metadata only and supports metadata updates', async () => {
    const stations = database.getRepository(DhmHydrologyStation);
    await stations.save(stations.create({
      station_id: 5047,
      station_name: 'Station name',
      river_name: 'River',
      latitude: 27.7,
      longitude: 85.3,
      district: 'Kathmandu',
      description: 'Station description',
      is_active: true,
      metadata_updated_at: new Date('2026-01-01T00:00:00.000Z'),
    }));

    await stations.update(
      { station_id: 5047 },
      {
        description: 'Updated station description',
        latitude: 27.8,
        metadata_updated_at: new Date('2026-02-01T00:00:00.000Z'),
      },
    );

    const saved = await stations.findOneByOrFail({ station_id: 5047 });
    expect(saved).toMatchObject({
      station_name: 'Station name',
      river_name: 'River',
      latitude: 27.7,
      longitude: 85.3,
      district: 'Kathmandu',
      description: 'Updated station description',
      latitude: 27.8,
    });
    expect(saved.metadata_updated_at?.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    const columns = await database.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'dhm_hydrology_station'
    `) as Array<{ column_name: string }>;
    expect(columns.map(column => column.column_name)).not.toEqual(expect.arrayContaining([
      'elevation',
      'point_value',
      'point_observed_at',
      'fetched_at',
    ]));
  });

  it('enforces unique DHM station IDs', async () => {
    const stations = database.getRepository(DhmHydrologyStation);
    await expect(stations.insert({
      station_id: 5047,
      station_name: 'Duplicate station',
    })).rejects.toThrow();
  });
});
