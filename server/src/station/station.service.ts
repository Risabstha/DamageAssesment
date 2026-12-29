import {
  BadRequestException,
  BadGatewayException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
  type MessageEvent,
} from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { parseExpressionAt } from 'acorn';
import { load } from 'cheerio';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { DhmHydrologyStation } from '../database/entities/dhm_hydrology_station.entity.js';
import { StationRepository } from './station.repository.js';
import { RedisStore } from '../config/redis.store.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { CreateStationInput } from '../common/pipes/station.pipes.js';

// --------------------------------------------------
// CONFIGURATION
// --------------------------------------------------

const REFRESH_INTERVAL = 11 * 60 * 1000;
const STATION_CACHE_TTL_SECONDS = Number(
  process.env.HYDROLOGY_STATION_CACHE_TTL_SECONDS ?? 2 * 60 * 60,
);
if (
  !Number.isSafeInteger(STATION_CACHE_TTL_SECONDS) ||
  STATION_CACHE_TTL_SECONDS < 1
) {
  throw new Error(
    'HYDROLOGY_STATION_CACHE_TTL_SECONDS must be a positive integer.',
  );
}
const CSV_COLUMNS = [
  'id',
  'station_id',
  'station_name',
  'river_name',
  'latitude',
  'longitude',
  'river_bed_elevation',
  'elevation',
  'point_value',
  'point_observed_at',
  'district',
  'description',
  'is_active',
  'metadata_updated_at',
  'fetched_at',
  'created_at',
] as const;

// --------------------------------------------------
// TYPES
// --------------------------------------------------

export type HydrologyStation = {
  id: number;
  station_name: string;
  river_name: string | null;
  latitude: number;
  longitude: number;
  elevation: number | null;
  point_value: number | null;
  point_observed_at: string | null;
  district: string | null;
  description: string | null;
  fetched_at: string;
};

export type StationConfiguration = {
  id: number;
  station_id: number;
  station_name: string;
  river_name: string | null;
  latitude: number | null;
  longitude: number | null;
  elevation: number | null;
  district: string | null;
  description: string | null;
  is_active: boolean;
  metadata_updated_at: Date | null;
  created_at: Date;
};

export type HydrologyStationsSnapshot = {
  stations: HydrologyStation[];
  failed_station_ids: number[];
  expected_station_count: number;
};

type StationMetadataInput = Pick<
  DhmHydrologyStation,
  | 'station_name'
  | 'river_name'
  | 'latitude'
  | 'longitude'
  | 'elevation'
  | 'district'
  | 'description'
>;

type DhmStationMetadata = Omit<
  StationMetadataInput,
  'latitude' | 'longitude'
> & {
  latitude: number;
  longitude: number;
  elevation: number | null;
};

type CsvDocument = {
  columns: string[];
  rows: Map<number, Record<string, string>>;
};
// --------------------------------------------------
// VALIDATION HELPERS
// --------------------------------------------------
//? Returns the trimmed string or null if the value is empty or undefined. Throws an error if the value is not a string.
function nullableText(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value !== 'string') {
    throw new Error(`Invalid ${field}.`);
  }

  return value.trim() || null;
}

function numberField(value: unknown, field: string): number {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    String(value).trim() === ''
  ) {
    throw new Error(`Missing ${field}.`);
  }

  const number = Number(value);

  if (!Number.isFinite(number)) {
    throw new Error(`Invalid ${field}.`);
  }

  return number;
}

//? Validates a station configuration object and ensures all required fields are present and correctly formatted. Throws an error if validation fails.
function validateConfiguration(value: unknown): StationConfiguration {
  //* Checks if the input is a valid object representing a station configuration
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid station configuration.');
  }

  //* Casts the input to a record for easier property access , TypeScript understands record as: {  [key: string]: unknown; }  where, keys are strings and whose values can be anything
  const record = value as Record<string, unknown>;
  const id = record.id;                 //* db save operation returns it so we can track the record in the database
  const stationId = record.station_id;
  const stationName = nullableText(record.station_name, 'station name');
  const latitude = record.latitude;
  const longitude = record.longitude;
  const elevation = record.elevation;
  const nullableDate = (date: unknown, field: string): Date | null => {
    if (date === null || date === undefined) return null;
    const parsed = date instanceof Date ? date : new Date(String(date));
    if (!Number.isFinite(parsed.getTime()))
      throw new Error(`Invalid ${field}.`);
    return parsed;
  };
  const createdAt = nullableDate(record.created_at, 'creation time');
  if (
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    typeof stationId !== 'number' ||
    !Number.isSafeInteger(stationId) ||
    stationId < 1 ||
    !stationName ||
    stationName.length > 255 ||
    (latitude !== null &&
      (typeof latitude !== 'number' ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90)) ||
    (longitude !== null &&
      (typeof longitude !== 'number' ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180)) ||
    (elevation !== null &&
      (typeof elevation !== 'number' || !Number.isFinite(elevation))) ||
    typeof record.is_active !== 'boolean' ||
    !createdAt
  ) {
    throw new Error('Invalid station configuration.');
  }
  //* Helper function to validate and return a trimmed string or null for optional text fields. Throws an error if the string exceeds the specified max length.
  const text = (field: string, maxLength: number): string | null => {
    const result = nullableText(record[field], field);
    if (result && result.length > maxLength)
      throw new Error(`Invalid ${field}.`);
    return result;
  };
  return {
    id,       
    station_id: stationId,
    station_name: stationName,
    river_name: text('river_name', 255),
    latitude: latitude as number | null,
    longitude: longitude as number | null,
    elevation: elevation as number | null,
    district: text('district', 100),
    description: text('description', Number.MAX_SAFE_INTEGER),      //* max_safe_integer - 9,007,199,254,740,991 (2⁵³ − 1).
    is_active: record.is_active,
    metadata_updated_at: nullableDate(
      record.metadata_updated_at,
      'metadata update time',
    ),
    created_at: createdAt,
  };
}

// --------------------------------------------------
// PARSE DHM STATION PAGE : Extracts hydrological station metadata from an HTML webpage and converts it into a standardized HydrologyStation object.
// --------------------------------------------------

export function parseStationPage(
  html: string,
  id: number,
  _fetchedAt?: string,
): DhmStationMetadata {
  //? This searches the HTML source for a JavaScript variable declaration similar to:
  const assignment = /\bvar\s+river\s*=\s*/.exec(html);

  //? If the variable is not found: The function stops and reports an error.
  if (!assignment) {
    throw new Error('Station metadata was not found in the page.');
  }

  //? parseExpressionAt() is provided by the Acorn JavaScript parser.
  //- It parses a JavaScript expression starting at a given position in the source code.
  //? The result is an Abstract Syntax Tree (AST) node representing the parsed expression.
  const expression = parseExpressionAt(
    html,
    assignment.index + assignment[0].length,
    { ecmaVersion: 'latest' },
  );

  //? This ensures that the extracted JavaScript expression is a string literal.
  if (expression.type !== 'Literal' || typeof expression.value !== 'string') {
    throw new Error('Invalid station metadata literal.');
  }

  const raw: unknown = JSON.parse(expression.value);

  //? This checks five things:
  //- The extracted data is not null.
  //- The extracted data is an object.
  //- The object contains an id.
  //- The extracted station ID matches the requested ID.
  //- The object contains a string name.
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('id' in raw) ||
    raw.id !== id ||
    !('name' in raw) ||
    typeof raw.name !== 'string' ||
    !raw.name.trim()
  ) {
    throw new Error('Station metadata does not match the requested station.');
  }

  //? Extract the station name and river name
  const source = raw as Record<string, unknown>;

  const separator = raw.name.search(/\s+at\s+/i);

  const latitude = numberField(source.latitude, 'latitude');
  const longitude = numberField(source.longitude, 'longitude');
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new Error('Station coordinates are out of range.');
  }
  const elevation =
    source.elevation === null ||
    source.elevation === undefined ||
    source.elevation === ''
      ? null
      : numberField(source.elevation, 'elevation');
  return {
    station_name: raw.name.trim(),
    river_name:
      separator === -1 ? null : raw.name.slice(0, separator).trim() || null,
    latitude,
    longitude,
    elevation,
    district: nullableText(source.district, 'district'),
    description: nullableText(source.description, 'description'),
  };
}

// --------------------------------------------------
// PARSE POST API OBSERVATION TABLE : function extracts the latest hydrological observation (measurement and observation date/time) from an HTML table on the DHM station webpage.
// --------------------------------------------------
//? Uses api to parse the HTML table containing the latest hydrological observation.
export function parsePointTable(html: string): {
  elevation: number | null;
  point_value: number | null;
  point_observed_at: string | null;
} {
  const $ = load(html);

  const table = $('table#tablegeneral');

  const headings = table
    .find('thead th')
    .map((_, element) => $(element).text().trim())
    .get();

  if (
    headings.length !== 2 ||
    headings[0] !== 'Date' ||
    !['Point', 'Elevation'].includes(headings[1])
  ) {
    throw new Error('Unexpected point observation table.');
  }

  const row = table.find('tbody tr').first();

  if (!row.length) {
    return {
      elevation: null,
      point_value: null,
      point_observed_at: null,
    };
  }

  const cells = row
    .find('td')
    .map((_, element) => $(element).text().replace(/\s+/g, ' ').trim())
    .get();

  if (cells.length === 1 && /no (data|observations?)/i.test(cells[0])) {
    return {
      elevation: null,
      point_value: null,
      point_observed_at: null,
    };
  }

  if (cells.length !== 2 || !cells[0]) {
    throw new Error('Invalid point observation row.');
  }

  const value = numberField(cells[1], headings[1].toLowerCase());
  return {
    elevation: headings[1] === 'Elevation' ? value : null,
    point_value: headings[1] === 'Point' ? value : null,
    point_observed_at: cells[0],
  };
}

// --------------------------------------------------
// STATION SERVICE
// - GET the station page (/hydrology/hms-Single/:id) to retrieve its HTML. The service also reads the form details from this page.
// - POST to DHM’s /site/getRiverWatchBySeriesId_Single endpoint, sending the CSRF token, date, period, and series ID to retrieve the latest observation.
// --------------------------------------------------

@Injectable()
export class StationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StationService.name);

  private readonly csvPath = resolve(
    process.env.HYDROLOGY_STATIONS_CSV || 'data/hydrology-stations.csv',
  );

  private readonly shutdown = new AbortController();

  private stations = new Map<number, HydrologyStation>();

  private stationConfigurations: StationConfiguration[] = [];

  private stationConfigurationsPromise: Promise<StationConfiguration[]> | null =
    null;

  private failures: number[] = [];

  private interval: ReturnType<typeof setInterval> | null = null;

  private running = false;

  private csvWriteQueue: Promise<void> = Promise.resolve();

  private stationCacheWriteQueue: Promise<void> = Promise.resolve();

  private readonly deletedStationIds = new Set<number>();

  private readonly deletingStationIds = new Set<number>();

  private readonly pendingMetadataSync = new Map<
    number,
    StationConfiguration
  >();

  private readonly pendingObservationSync = new Map<number, HydrologyStation>();

  constructor(
    private readonly stationRepository: StationRepository,
    private readonly redis: RedisStore,
  ) {}

  /*
   ? SSE - Server-Sent Events for streaming station updates to clients in real-time
      *  This method creates a separate SSE stream for each connected client. 
      *  When a client connects, it immediately receives the current station data, then receives updates whenever this.updates emits. 
      *  A heartbeat is sent every 25 seconds to help keep the connection active.
   */
  private readonly updates = new Subject<MessageEvent>(); //* Emits station updates to all connected SSE clients

  streamStations(): Observable<MessageEvent> {
    //* Returns an observable that clients can subscribe to for receiving SSE updates
    return new Observable((subscriber) => {
      const subscription = this.updates.subscribe(subscriber); //* Subscribe the client to station updates
      let connected = true;
      void this.getStations().then(
        (data) => {
          if (connected) subscriber.next({ type: 'stations', data });
        },
        (error) => {
          if (connected) subscriber.error(error);
        },
      );
      const heartbeat = setInterval(() => {
        subscriber.next({ type: 'heartbeat', data: '' }); //* Send a heartbeat event every 25 seconds to keep the connection alive
      }, 25_000);
      return () => {
        //* cleans up the timer and subscription when the client disconnects.
        connected = false;
        clearInterval(heartbeat); //* Clear the heartbeat interval when the client unsubscribes
        subscription.unsubscribe(); //* Unsubscribe the client from station updates when they disconnect
      };
    });
  }

  // ------------------------------------------------
  // INITIALIZATION
  // ------------------------------------------------

  async onModuleInit() {
    const configurations = await this.getStationConfigurations();
    await this.applyStationConfigurations(configurations);
    for (const configuration of configurations) {
      this.pendingMetadataSync.set(configuration.station_id, configuration);
    }
    await this.retryPendingMetadataSync();
    this.logger.log(
      `Loaded ${this.stations.size} active stations from station configuration.`,
    );

    void this.refresh();
    this.interval = setInterval(() => {
      void this.refresh();
    }, REFRESH_INTERVAL);
    this.logger.log('DHM hydrology auto-refresh started (11 minutes).');
  }

  // ------------------------------------------------
  // SHUTDOWN
  // ------------------------------------------------

  onModuleDestroy() {
    this.shutdown.abort();
    this.updates.complete(); //* Complete the updates subject to notify all subscribers that no more events will be emitted

    if (this.interval) {
      clearInterval(this.interval);
    }
  }

  // ------------------------------------------------
  // GET STATIONS
  // ------------------------------------------------

  async getStations(): Promise<HydrologyStationsSnapshot> {
    await this.applyStationConfigurations(
      await this.getStationConfigurations(),
    );
    const snapshot = this.snapshot();
    if (!snapshot.stations.length) {
      throw new ServiceUnavailableException(
        'Hydrology station data is not available yet.',
      );
    }
    return snapshot;
  }

  async listStationConfigurations(): Promise<StationConfiguration[]> {
    return this.getStationConfigurations();
  }

  //* Tries to read station configurations from Redis first, then PostgreSQL on a cache miss. If the database is empty, it imports station metadata from the CSV.
  async listStationConfigurationsPage(pagination: PaginationInput) {
    return this.stationConfigurationsPage(await this.getStationConfigurations(), pagination);
  }

  async searchStationConfigurationsPage(pagination: PaginationInput, query: string) {
    const name = query.toLowerCase();                               //* convert query to lowercase for case-insensitive search
    const id = /^\d+$/.test(query) ? Number(query) : null;          //* convert query to number if it consists only of digits, otherwise set to null
    
    //* Stations are loaded from Redis, or PostgreSQL on a cache miss.
    //* .filter() keeps stations whose ID exactly matches a numeric query or whose name contains the query, ignoring case.
    const configurations = (await this.getStationConfigurations()).filter((station) =>
      (id !== null && Number.isSafeInteger(id) && station.station_id === id) ||
      station.station_name.toLowerCase().includes(name),
    );
    return this.stationConfigurationsPage(configurations, pagination);
  }

  async listStationConfigurationsByStatusPage(pagination: PaginationInput, isActive: boolean) {
    const configurations = (await this.getStationConfigurations()).filter(
      (station) => station.is_active === isActive,
    );
    return this.stationConfigurationsPage(configurations, pagination);
  }

  private stationConfigurationsPage(configurations: StationConfiguration[], { page, limit }: PaginationInput) {
    configurations = [...configurations].sort((a, b) => a.station_id - b.station_id);
    const total = configurations.length;
    const offset = (page - 1) * limit;
    return {
      stations: configurations.slice(offset, offset + limit).map((configuration) => ({
        // ...configuration,
        station_id: configuration.station_id,
        station_name: configuration.station_name,
        river_name: configuration.river_name,
        latitude: configuration.latitude,
        longitude: configuration.longitude,
        // elevation: configuration.elevation,
        district: configuration.district,
        description: configuration.description,
        is_active: configuration.is_active,
        metadata_updated_at: configuration.metadata_updated_at,
        created_at: configuration.created_at,
        river_bed_elevation: configuration.elevation,
      })),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  private snapshot(): HydrologyStationsSnapshot {
    const activeCount = this.stationConfigurations.filter(
      (configuration) => configuration.is_active,
    ).length;
    return {
      stations: [...this.stations.values()].sort((a, b) => a.id - b.id),
      failed_station_ids: [...this.failures].sort((a, b) => a - b),
      expected_station_count: activeCount,
    };
  }

  //* Retrieves the current snapshot of hydrology stations from Redis (or PostgreSQL on cache miss), including active stations, failed station IDs, and expected station count.
  private async getStationConfigurations(): Promise<StationConfiguration[]> {
    if (this.stationConfigurationsPromise)
      return (await this.stationConfigurationsPromise).filter(
        (configuration) => !this.deletedStationIds.has(configuration.station_id),
      );
    const pending = this.loadStationConfigurations();
    this.stationConfigurationsPromise = pending;
    try {
      const configurations = (await pending).filter(
        (configuration) => !this.deletedStationIds.has(configuration.station_id),
      );
      this.stationConfigurations = [...configurations];
      return configurations;
    } finally {
      if (this.stationConfigurationsPromise === pending)
        this.stationConfigurationsPromise = null;
    }
  }

  private async loadStationConfigurations(): Promise<StationConfiguration[]> {
    let configurations = await this.readStationConfigurationCache();
    if (configurations) return configurations;

    let records = await this.stationRepository.findAll();
    if (!records.length) records = await this.importLegacyCsvStations();
    configurations = records.map((record) => validateConfiguration(record));
    await this.writeStationConfigurationCache(configurations);
    return configurations;
  }

  private async readStationConfigurationCache(): Promise<
    StationConfiguration[] | null
  > {
    try {
      const cached = await this.redis.getStationConfigurations();
      if (cached === null) return null;
      const value: unknown = JSON.parse(cached);
      if (!Array.isArray(value))
        throw new Error('Invalid station configuration cache.');
      return value
        .map(validateConfiguration)
        .sort((a, b) => a.station_id - b.station_id);
    } catch (error) {
      this.logger.warn(
        `Station configuration cache unavailable; loading PostgreSQL. ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  //* writes the updated station configurations to the Redis cache.
  private async writeStationConfigurationCache(
    configurations: StationConfiguration[],
    requireInvalidation = false,
  ) {
    const operation = this.stationCacheWriteQueue.then(async () => {
      try {
        await this.redis.setStationConfigurations(
          JSON.stringify(configurations.filter(
            (configuration) => !this.deletedStationIds.has(configuration.station_id),
          )),
          STATION_CACHE_TTL_SECONDS,
        );
      } catch (error) {
        this.logger.error(
          `Could not update station configuration cache. ${error instanceof Error ? error.message : String(error)}`,
        );
        try {
          await this.redis.invalidateStationConfigurations();
        } catch (invalidateError) {
          this.logger.warn(
            `Could not invalidate station configuration cache. ${invalidateError instanceof Error ? invalidateError.message : String(invalidateError)}`,
          );
          if (requireInvalidation) throw invalidateError;
        }
      }
    });
    this.stationCacheWriteQueue = operation.catch(() => undefined);
    await operation;
  }

  //? applies the updated station configurations to the in-memory snapshot to make configuration changes visible immediately.
  /*
   1. applyStationConfigurations rebuilds the in-memory station snapshot:
   2. Sorts the configurations and reads existing observations from CSV.
   3. Includes active stations with coordinates, combining their metadata with saved or previous observations.
   4. Skips inactive stations and marks stations with missing coordinates as failed.
   5. Replaces the old snapshot with the new one.
   */
  private async applyStationConfigurations(
    configurations: StationConfiguration[],
  ) {
    let csvRows = new Map<number, Record<string, string>>();
    try {
      csvRows = (await this.readCsvDocument()).rows;
    } catch (error) {
      this.logger.error(
        'Could not load hydrology station CSV; retaining in-memory observations.',
        error instanceof Error ? error.message : String(error),
      );
    }
    this.stationConfigurations = configurations
      .filter((configuration) => !this.deletedStationIds.has(configuration.station_id))
      .sort((a, b) => a.station_id - b.station_id);
    const next = new Map<number, HydrologyStation>();
    const invalidCoordinates: number[] = [];
    for (const configuration of this.stationConfigurations) {
      if (!configuration.is_active) continue;
      if (configuration.latitude === null || configuration.longitude === null) {
        invalidCoordinates.push(configuration.station_id);
        continue;
      }
      const previous = this.stations.get(configuration.station_id);
      next.set(
        configuration.station_id,
        this.toHydrologyStation(
          configuration,
          csvRows.get(configuration.station_id),
          previous,
        ),
      );
    }
    this.stations = next;
    this.failures = [
      ...new Set([
        ...this.failures.filter((id) =>
          this.stationConfigurations.some(
            (configuration) =>
              configuration.is_active && configuration.station_id === id,
          ),
        ),
        ...invalidCoordinates,
      ]),
    ];
  }

  private async importLegacyCsvStations(): Promise<DhmHydrologyStation[]> {
    const csv = await this.readCsvDocument();
    if (!csv.rows.size) return [];
    const records: Partial<DhmHydrologyStation>[] = [];
    for (const [stationId, row] of csv.rows) {
      const stationName = nullableText(row.station_name, 'station name');
      if (!stationName) continue;
      records.push({
        station_id: stationId,
        station_name: stationName,
        river_name: nullableText(row.river_name, 'river name'),
        latitude: this.csvNumber(row.latitude),
        longitude: this.csvNumber(row.longitude),
        elevation: this.csvNumber(row.river_bed_elevation),
        district: nullableText(row.district, 'district'),
        description: nullableText(row.description, 'description'),
        is_active: row.is_active !== 'false',
        metadata_updated_at: this.csvDate(row.metadata_updated_at),
      });
    }
    if (records.length) return this.stationRepository.insertMany(records);
    return [];
  }

  // ------------------------------------------------
  // REFRESH ALL STATIONS
  // ------------------------------------------------

  async refresh() {
    if (this.running || this.shutdown.signal.aborted) return;
    this.running = true;
    try {
      const configurations = await this.getStationConfigurations();
      await this.applyStationConfigurations(configurations);
      await this.retryPendingCsvSync();
      const active = configurations.filter(
        (configuration) => configuration.is_active,
      );
      const results = await Promise.all(
        active.map(async (configuration) => {
          const id = configuration.station_id;
          if (
            configuration.latitude === null ||
            configuration.longitude === null
          ) {
            return {
              id,
              station: null,
              failed: true,
              observationUpdated: false,
            };
          }
          const previous =
            this.stations.get(id) ??
            this.toHydrologyStation(configuration, undefined);
          try {
            const response = await fetch(
              `https://dhm.gov.np/hydrology/hms-Single/${id}`,
              {
                signal: AbortSignal.any([
                  this.shutdown.signal,
                  AbortSignal.timeout(15_000),
                ]),
              },
            );
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const html = await response.text();
            const observation = await this.fetchPoint(html, response);
            if (
              (observation.point_value === null &&
                observation.elevation === null) ||
              observation.point_observed_at === null
            ) {
              return {
                id,
                station: previous,
                failed: false,
                observationUpdated: false,
              };
            }
            const fetchedAt = new Date().toISOString();
            return {
              id,
              station: {
                ...previous,
                elevation: observation.elevation,
                point_value: observation.point_value,
                point_observed_at: observation.point_observed_at,
                fetched_at: fetchedAt,
              },
              failed: false,
              observationUpdated: true,
            };
          } catch (error) {
            this.logger.error(
              `Could not refresh station ${id}`,
              error instanceof Error ? error.message : String(error),
            );
            return {
              id,
              station: previous,
              failed: true,
              observationUpdated: false,
            };
          }
        }),
      );
      if (this.shutdown.signal.aborted) return;
      const currentResults = results.filter(
        (result) => !this.deletedStationIds.has(result.id),
      );
      this.failures = currentResults
        .filter((result) => result.failed)
        .map((result) => result.id);
      for (const result of currentResults) {
        if (result.station) this.stations.set(result.id, result.station);
      }
      const observations = currentResults
        .filter((result) => result.observationUpdated && result.station)
        .map((result) => result.station!);
      if (observations.length) {
        for (const station of observations)
          this.pendingObservationSync.set(station.id, station);
        await this.retryPendingObservationSync();
      }
      this.updates.next({ type: 'stations', data: this.snapshot() });
    } catch (error) {
      this.logger.error(
        'Could not refresh hydrology station configurations.',
        error instanceof Error ? error.stack : String(error),
      );
      this.updates.next({
        type: 'station-error',
        data: {
          message: 'Could not refresh hydrology station configurations.',
        },
      });
    } finally {
      this.running = false;
    }
  }

  private async retryPendingCsvSync() {
    await this.retryPendingMetadataSync();
    await this.retryPendingObservationSync();
  }

  //? This queues the station’s metadata change and immediately tries to write it to the existing CSV row. If writing fails, it stays queued for a later retry.
  private async retryPendingMetadataSync() {
    if (!this.pendingMetadataSync.size) return;
    const pending = [...this.pendingMetadataSync.values()];
    try {
      await this.writeCsvMetadata(pending);
      for (const configuration of pending)
        this.pendingMetadataSync.delete(configuration.station_id);
    } catch (error) {
      this.logger.error(
        'Could not synchronize station metadata to CSV; it will be retried.',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  private async retryPendingObservationSync() {
    if (!this.pendingObservationSync.size) return;
    const pending = [...this.pendingObservationSync.values()];
    try {
      await this.writeCsvObservations(pending);
      for (const station of pending)
        this.pendingObservationSync.delete(station.id);
    } catch (error) {
      this.logger.error(
        'Could not synchronize station observations to CSV; they will be retried.',
        error instanceof Error ? error.message : String(error),
      );
      this.updates.next({
        type: 'station-error',
        data: { message: 'Could not save hydrology station data.' },
      });
    }
  }

  //? Admin adds - station_id and optionally elevation: rest are fetched from DHM metadata(website)
  private async fetchStationMetadata(stationId: number): Promise<DhmStationMetadata> {
    for (let attempt = 1; ; attempt++) {
      let retryable = true;
      try {
        let response: Response;
        let html: string;
        try {
          response = await fetch(
            `https://dhm.gov.np/hydrology/hms-Single/${stationId}`,
            { signal: AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(15_000)]) },
          );
          if (response.status === 404) throw new NotFoundException('DHM station was not found.');
          if (!response.ok) {
            retryable = response.status === 429 || response.status >= 500;
            throw new ServiceUnavailableException(`DHM station metadata returned HTTP ${response.status}.`);
          }
          html = await response.text();
        } catch (error) {
          if (error instanceof NotFoundException || error instanceof ServiceUnavailableException) throw error;
          throw new ServiceUnavailableException('Could not retrieve station metadata from DHM.', { cause: error });
        }
        try {
          return parseStationPage(html, stationId);
        } catch (error) {
          throw new BadGatewayException('DHM returned invalid station metadata.', { cause: error });
        }
      } catch (error) {
        if (error instanceof NotFoundException) throw error;
        const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
        this.logger.warn(
          `DHM metadata attempt ${attempt}/3 failed for station ${stationId}: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
        if (attempt >= 3 || !retryable || this.shutdown.signal.aborted) throw error;
        await delay(attempt * 500, undefined, { signal: this.shutdown.signal });
      }
    }
  }

  async addNewStation(
    input: CreateStationInput,
  ): Promise<StationConfiguration> {
    //* checks if the station_id already exists
    const stationId = input.station_id;
    if (this.deletingStationIds.has(stationId)) {
      throw new ConflictException('Station deletion is in progress.');
    }
    if (await this.stationRepository.findByStationId(stationId)) {
      throw new ConflictException(
        'A station with this station_id already exists.',
      );
    }

    const metadata = await this.fetchStationMetadata(stationId);
    if (this.deletingStationIds.has(stationId)) {
      throw new ConflictException('Station deletion is in progress.');
    }
    const record = await this.stationRepository.insert({
      station_id: stationId,
      station_name: metadata.station_name,
      river_name: metadata.river_name,
      latitude: metadata.latitude,
      longitude: metadata.longitude,
      elevation: input.elevation ?? null,
      district: metadata.district,
      description: metadata.description,
      is_active: true,
      metadata_updated_at: new Date(),
    });
    this.deletedStationIds.delete(stationId);
    const configuration = validateConfiguration(record);    //* validates the station record and returns the configuration object
    await this.publishConfigurationChange(configuration);  //* publishes the configuration change to notify other parts of the system about the updated station metadata. ( update in-memory snapshot immediately , update csv row if possible )
    return configuration;
  } 

  async updateStation(
    stationId: number,
    input: unknown,
  ): Promise<StationConfiguration> {
    // this.requireStationId(stationId);                   //* only adds protection if the service is called directly, bypassing the controller. Otherwise, it’s duplicate validation.
    const metadata = this.parseMetadata(input);
    const existing = await this.stationRepository.findByStationId(stationId);
    if (!existing) throw new NotFoundException('Station not found.');
    if (Object.entries(metadata).every(([field, value]) => Reflect.get(existing, field) === value)) {
      throw new BadRequestException('cannot be same as existing');
    }
    const updated = await this.stationRepository.update(stationId, {
      ...metadata,
      metadata_updated_at: new Date(),
    });
    if (!updated) throw new NotFoundException('Station not found.');
    const record = await this.stationRepository.findByStationId(stationId);
    if (!record) throw new NotFoundException('Station not found.');
    const configuration = validateConfiguration(record);
    await this.publishConfigurationChange(configuration);
    return configuration;
  }

  async setStationStatus(
    stationId: number,
    input: unknown,
  ): Promise<{ station_id: number; is_active: boolean }> {
    // this.requireStationId(stationId);          //* only adds protection if the service is called directly, bypassing the controller. Otherwise, it’s duplicate validation.
    if (
      !input ||
      typeof input !== 'object' ||
      !('is_active' in input) ||
      typeof input.is_active !== 'boolean' ||
      Object.keys(input).length !== 1
    ) {
      throw new BadRequestException(
        'Body must contain only a boolean is_active field.',
      );
    }
    const existing = await this.stationRepository.findByStationId(stationId);
    if (!existing) throw new NotFoundException('Station not found.');
    if (existing.is_active === input.is_active) {
      throw new BadRequestException('cannot be same as existing');
    }
    const updated = await this.stationRepository.update(stationId, {
      is_active: input.is_active,
    });
    if (!updated) throw new NotFoundException('Station not found.');
    const record = await this.stationRepository.findByStationId(stationId);
    if (!record) throw new NotFoundException('Station not found.');
    const configuration = validateConfiguration(record);
    await this.publishConfigurationChange(configuration);
    return { station_id: stationId, is_active: record.is_active };
  }

  async deleteStations(stationIds: number[]): Promise<{ success: true; deleted: number }> {
    if (stationIds.some((id) => this.deletingStationIds.has(id))) {           //* Checks whether any ID is already being deleted, and prevents concurrent deletion of the same station.
      throw new ConflictException('Station deletion is in progress.');
    }
    for (const id of stationIds) this.deletingStationIds.add(id);             //* then, marks all deletion requested IDs as in progress.
    
    const markedIds: number[] = [];
    const removedRows = new Map<number, Record<string, string>>();            //* It saves the removed rows in removedRows, then removes them from the CSV.
    let csvUpdated = false;
    let databaseDeleted = false;
    try {
      await this.getStationConfigurations();

      //* Inside a transaction, it deletes all requested IDs. If the affected count differs from the requested count, it throws an error and PostgreSQL rolls back.
      await this.stationRepository.deleteMany(stationIds, async (deletedCount) => {
        if (deletedCount !== stationIds.length) {
          throw new NotFoundException('One or more stations were not found.');
        }
        for (const id of stationIds) {
          if (!this.deletedStationIds.has(id)) {
            this.deletedStationIds.add(id);
            markedIds.push(id);
          }
        }
        //* After marking IDs as deleted in the database, it proceeds to update the CSV document accordingly.
        await this.updateCsvDocument((document) => {
          for (const id of stationIds) {
            const row = document.rows.get(id);
            if (row) removedRows.set(id, row);
            document.rows.delete(id);
          }
          return removedRows.size > 0;
        });
        csvUpdated = true;
      });
      databaseDeleted = true;
      const deleted = new Set(stationIds);
      for (const id of stationIds) {
        this.pendingMetadataSync.delete(id);
        this.pendingObservationSync.delete(id);
        this.stations.delete(id);
      }
      this.stationConfigurations = this.stationConfigurations.filter(
        (station) => !deleted.has(station.station_id),
      );
      this.failures = this.failures.filter((id) => !deleted.has(id));
      try {
        //* replaces the Redis station-configuration cache with the updated station configurations after deletion.
        await this.writeStationConfigurationCache(this.stationConfigurations, true);
      } catch (error) {
        throw new InternalServerErrorException(
          'Stations were deleted, but the station cache could not be synchronized.',
          { cause: error },
        );
      } finally {
        this.updates.next({ type: 'stations', data: this.snapshot() });
      }
      return { success: true, deleted: stationIds.length };
    } catch (error) {
      if (!databaseDeleted) {
        const cleanupErrors: unknown[] = [];
        if (csvUpdated && removedRows.size) {
          try {
            await this.updateCsvDocument((document) => {
              for (const [id, row] of removedRows) document.rows.set(id, row);
              return true;
            });
          } catch (restoreError) {
            cleanupErrors.push(restoreError);
          }
        }
        for (const id of markedIds) this.deletedStationIds.delete(id);
        if (markedIds.length) {
          try {
            await this.redis.invalidateStationConfigurations();
            await this.applyStationConfigurations(await this.getStationConfigurations());
          } catch (restoreError) {
            cleanupErrors.push(restoreError);
          }
        }
        if (cleanupErrors.length) {
          throw new InternalServerErrorException(
            'Bulk deletion failed and station data could not be fully restored.',
            { cause: new AggregateError([error, ...cleanupErrors]) },
          );
        }
      }
      throw error;
    } finally {
      for (const id of stationIds) this.deletingStationIds.delete(id);
    }
  }

  async deleteStation(stationId: number): Promise<{ success: true }> {
    if (this.deletingStationIds.has(stationId)) {
      throw new ConflictException('Station deletion is in progress.');
    }
    this.deletingStationIds.add(stationId);
    let databaseDeleted = false;
    let markedDeleted = false;
    let removedRow: Record<string, string> | undefined;
    try {
      await this.getStationConfigurations();
      const record = await this.stationRepository.findByStationId(stationId);
      if (!record) throw new NotFoundException('Station not found.');
      if (!this.deletedStationIds.has(stationId)) {
        this.deletedStationIds.add(stationId);
        markedDeleted = true;
      }
      await this.updateCsvDocument((document) => {
        removedRow = document.rows.get(stationId);
        return document.rows.delete(stationId);
      });
      try {
        const deleted = await this.stationRepository.delete(stationId);
        if (!deleted) throw new NotFoundException('Station not found.');
        databaseDeleted = true;
      } catch (error) {
        if (removedRow) {
          const row = removedRow;
          try {
            await this.updateCsvDocument((document) => {
              document.rows.set(stationId, row);
              return true;
            });
          } catch (restoreError) {
            throw new AggregateError([error, restoreError], 'Could not delete the station or restore its CSV row.');
          }
        }
        throw error;
      }
      this.pendingMetadataSync.delete(stationId);
      this.pendingObservationSync.delete(stationId);
      this.stationConfigurations = this.stationConfigurations.filter(
        (configuration) => configuration.station_id !== stationId,
      );
      this.stations.delete(stationId);
      this.failures = this.failures.filter((id) => id !== stationId);
      try {
        await this.writeStationConfigurationCache(this.stationConfigurations, true);
      } finally {
        this.updates.next({ type: 'stations', data: this.snapshot() });
      }
      return { success: true };
    } finally {
      if (!databaseDeleted && markedDeleted) this.deletedStationIds.delete(stationId);
      this.deletingStationIds.delete(stationId);
    }
  }

  //? Parses and validates station metadata input. Throws BadRequestException if the input is invalid. The 'partial' flag indicates whether this is a partial update (PATCH) or a full creation (POST).
  private parseMetadata(input: unknown): Partial<StationMetadataInput> {
    //* Safety net : check to ensure the input is an object and not an array or null.
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('A station metadata object is required.');
    }
    //* Cast the input to a record for easier property access.
    const body = input as Record<string, unknown>;

    //* Define the set of allowed fields for station metadata.
    const allowed = new Set([
      'station_name',
      'river_name',
      'latitude',
      'longitude',
      'elevation',
      'district',
      'description',
    ]);

    //* Ensure that the input does not contain any unsupported fields.
    if (Object.keys(body).some((key) => !allowed.has(key))) {
      throw new BadRequestException(
        'Station metadata contains unsupported fields.',
      );
    }

    //* Validate that station_id is not being changed in a partial update.
    //* Initialize the metadata object that will hold the (validated) station metadata.
    const metadata: Partial<StationMetadataInput> = {};
    if ('station_name' in body) {
      if (
        typeof body.station_name !== 'string' ||
        !body.station_name.trim() ||
        body.station_name.trim().length > 255
      ) {
        throw new BadRequestException(
          'station_name must be 1 to 255 characters.',
        );
      }
      metadata.station_name = body.station_name.trim();
    }

    //* Validate and normalize the numeric fields: latitude, longitude, and elevation.
    for (const field of ['latitude', 'longitude', 'elevation'] as const) {
      if (!(field in body)) continue;
      const value = body[field];
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new BadRequestException(`${field} must be a finite number.`);
      }
      if (field === 'latitude' && (value < -90 || value > 90)) {
        throw new BadRequestException('latitude must be between -90 and 90.');
      }
      if (field === 'longitude' && (value < -180 || value > 180)) {
        throw new BadRequestException(
          'longitude must be between -180 and 180.',
        );
      }
      metadata[field] = value;
    }
    //* Validate and normalize the nullable text fields: river_name, district, and description.
    const nullableFields = [
      ['river_name', 255],
      ['district', 100],
      ['description', Number.MAX_SAFE_INTEGER], //* Maximum length for description is Number.MAX_SAFE_INTEGER characters.
    ] as const;
    for (const [field, maxLength] of nullableFields) {
      if (!(field in body)) continue;
      const value = body[field];
      if (value !== null && typeof value !== 'string') {
        throw new BadRequestException(`${field} must be text or null.`);
      }
      const text = typeof value === 'string' ? value.trim() : null;
      if (text && text.length > maxLength) {
        throw new BadRequestException(`${field} is too long.`);
      }
      metadata[field] = text;
    }
    if (Object.keys(metadata).length === 0) {
      throw new BadRequestException(
        'At least one station metadata field is required.',
      );
    }
    return metadata;
  }

  // //* Validates that the provided station ID is a positive integer.
  // private  requireStationId(stationId: number) {
  //   if (!Number.isSafeInteger(stationId) || stationId < 1) {
  //     throw new BadRequestException('Station ID must be a positive integer.');
  //   }
  // }

  private toHydrologyStation(
    configuration: StationConfiguration,
    row?: Record<string, string>,
    previous?: HydrologyStation,
  ): HydrologyStation {
    if (configuration.latitude === null || configuration.longitude === null) {
      throw new Error(
        `Station ${configuration.station_id} has no coordinates.`,
      );
    }
    const csvFetchedAt =
      row?.fetched_at && Number.isFinite(Date.parse(row.fetched_at))
        ? row.fetched_at
        : null;
    const fetchedAt =
      csvFetchedAt ||
      previous?.fetched_at ||
      configuration.metadata_updated_at?.toISOString() ||
      configuration.created_at.toISOString();
    const csvPoint = this.csvNumber(row?.point_value);
    const csvElevation = this.csvNumber(row?.elevation);
    const csvTime = row?.point_observed_at?.trim() || null;
    const hasCsvObservation =
      csvTime !== null && (csvPoint !== null || csvElevation !== null);
    const observationTime = hasCsvObservation
      ? csvTime
      : (previous?.point_observed_at ?? null);
    const pointValue = hasCsvObservation
      ? csvPoint
      : (previous?.point_value ?? null);
    const elevation = hasCsvObservation
      ? csvPoint === null
        ? csvElevation
        : null
      : (previous?.elevation ?? null);
    return {
      id: configuration.station_id,
      station_name: configuration.station_name,
      river_name: configuration.river_name,
      latitude: configuration.latitude,
      longitude: configuration.longitude,
      elevation: observationTime ? elevation : null,
      point_value: observationTime ? pointValue : null,
      point_observed_at:
        elevation === null && pointValue === null ? null : observationTime,
      district: configuration.district,
      description: configuration.description,
      fetched_at: fetchedAt,
    };
  }

  private csvNumber(value: string | null | undefined): number | null {
    if (value === null || value === undefined || value.trim() === '')
      return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  private csvDate(value: string | null | undefined): Date | null {
    if (value === null || value === undefined || value.trim() === '')
      return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }


  /*
   ? "publishConfigurationChange" propagates a station change after it’s saved:
   1. Replaces or adds the station in the in-memory configuration list, then sorts by ID.
   2. Updates the Redis configuration cache.
   3. Rebuilds the in-memory station snapshot.
   4. Queues and attempts to sync metadata to an existing CSV row.
   5. Sends the updated snapshot to connected clients through SSE.
   */
  private async publishConfigurationChange(
    configuration: StationConfiguration,
  ) {
    //* checks if the configuration.station_id already exists and replaces it, otherwise adds the new configuration.
    this.stationConfigurations = [
      ...this.stationConfigurations.filter(
        (current) => current.station_id !== configuration.station_id,
      ),
      configuration,
    ].sort((a, b) => a.station_id - b.station_id);      //* sorts based on station_id
    
    await this.writeStationConfigurationCache(this.stationConfigurations);      //* updates the Redis configuration cache with the new station configurations.
    
    await this.applyStationConfigurations(this.stationConfigurations);          //* rebuilds the in-memory station snapshot based on the updated configurations.
    
    //* queues the metadata for syncing to an existing CSV row.
    this.pendingMetadataSync.set(configuration.station_id, configuration);      //* stores the configuration in an in-memory Map, using station_id as the key. ||| adds the station’s metadata to the pending sync queue.
    await this.retryPendingMetadataSync();                                      //* attempts to write the queued metadata to the CSV row immediately.
   
    this.updates.next({ type: 'stations', data: this.snapshot() });    //* sends the updated snapshot to connected clients through SSE.
  }

  // ------------------------------------------------
  // FETCH LATEST POINT OBSERVATION
  // ------------------------------------------------

  private async fetchPoint(html: string, pageResponse: Response) {
    const $ = load(html);

    const form = $('#SeriesId_Data');

    const token = form.find('input[name="csrf_test_name"]').val();

    const date = form.find('input[name="date"]').val();

    const seriesId = form.find('input[name="seriesid"]').val();

    const cookies = pageResponse.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';', 1)[0])
      .join('; ');

    if (
      typeof token !== 'string' ||
      !token ||
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof seriesId !== 'string' ||
      !/^\d+$/.test(seriesId) ||
      !cookies ||
      !form.find('select[name="period"] option[value="1"]').length
    ) {
      throw new Error('Missing point observation form or session.');
    }

    const response = await fetch(
      'https://dhm.gov.np/site/getRiverWatchBySeriesId_Single',
      {
        method: 'POST',

        headers: {
          Accept: 'application/json',

          'Content-Type': 'application/x-www-form-urlencoded',

          'X-Requested-With': 'XMLHttpRequest',

          Origin: 'https://dhm.gov.np',

          Referer: pageResponse.url,

          Cookie: cookies,
        },

        body: new URLSearchParams({
          csrf_test_name: token,
          date,
          period: '1',
          seriesid: seriesId,
        }),

        signal: AbortSignal.any([
          this.shutdown.signal,
          AbortSignal.timeout(15_000),
        ]),
      },
    );

    if (!response.ok) {
      throw new Error(`Point observations returned HTTP ${response.status}.`);
    }

    const result: unknown = await response.json();

    if (
      !result ||
      typeof result !== 'object' ||
      !('status' in result) ||
      result.status !== 'success' ||
      !('data' in result) ||
      !result.data ||
      typeof result.data !== 'object' ||
      !('table' in result.data) ||
      typeof result.data.table !== 'string'
    ) {
      throw new Error('Invalid point observation response.');
    }

    return parsePointTable(result.data.table);
  }

  private async readCsvDocument(): Promise<CsvDocument> {
    let contents: string;
    try {
      contents = await readFile(this.csvPath, 'utf8');
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return { columns: [...CSV_COLUMNS], rows: new Map() };
      }
      throw error;
    }
    if (!contents.trim()) return { columns: [...CSV_COLUMNS], rows: new Map() };
    const parsedHeader = parse(contents, {
      to_line: 1,
      bom: true,
    }) as string[][];
    const columns = parsedHeader[0];
    if (!columns?.length)
      throw new Error('Hydrology station CSV has no header.');
    const records = parse(contents, {
      columns: true,
      bom: true,
      skip_empty_lines: true,
    }) as Record<string, string>[];
    const rows = new Map<number, Record<string, string>>();
    for (const record of records) {
      const stationId = numberField(
        record.station_id || record.id,
        'station id',
      );
      if (!Number.isSafeInteger(stationId) || stationId < 1) {
        throw new Error(
          'Hydrology station CSV contains an invalid station ID.',
        );
      }
      rows.set(stationId, record);
    }
    return { columns, rows };
  }

  private async writeCsvMetadata(configurations: StationConfiguration[]) {
    await this.updateCsvDocument((document) => {
      let changed = false;
      for (const configuration of configurations) {
        if (this.deletedStationIds.has(configuration.station_id)) continue;
        const row = document.rows.get(configuration.station_id);
        if (!row) continue;
        if (!document.columns.includes('river_bed_elevation')) {
          document.columns.push('river_bed_elevation');
        }
        this.applyConfigurationToCsvRow(row, document.columns, configuration);
        changed = true;
      }
      return changed;
    });
  }

  private async writeCsvObservations(stations: HydrologyStation[]) {
    await this.updateCsvDocument((document) => {
      let changed = false;
      for (const station of stations) {
        if (this.deletedStationIds.has(station.id)) continue;
        if (
          (station.point_value === null && station.elevation === null) ||
          station.point_observed_at === null
        )
          continue;
        const configuration = this.stationConfigurations.find(
          (item) => item.station_id === station.id,
        );
        if (!configuration) continue;
        for (const column of [
          'river_bed_elevation',
          'elevation',
          'point_value',
          'point_observed_at',
          'fetched_at',
        ]) {
          if (!document.columns.includes(column)) document.columns.push(column);
        }
        let row = document.rows.get(station.id);
        if (!row) {
          row = Object.fromEntries(
            document.columns.map((column) => [column, '']),
          );
          this.applyConfigurationToCsvRow(row, document.columns, configuration);
          this.setCsvField(
            row,
            document.columns,
            'created_at',
            configuration.created_at.toISOString(),
          );
          document.rows.set(station.id, row);
        }
        this.setCsvField(row, document.columns, 'id', String(station.id));
        this.setCsvField(
          row,
          document.columns,
          'station_id',
          String(station.id),
        );
        this.setCsvField(
          row,
          document.columns,
          'river_bed_elevation',
          configuration.elevation === null ? '' : String(configuration.elevation),
        );
        this.setCsvField(
          row,
          document.columns,
          'elevation',
          station.elevation === null ? '' : String(station.elevation),
        );
        this.setCsvField(
          row,
          document.columns,
          'point_value',
          station.point_value === null ? '' : String(station.point_value),
        );
        this.setCsvField(
          row,
          document.columns,
          'point_observed_at',
          station.point_observed_at,
        );
        this.setCsvField(
          row,
          document.columns,
          'fetched_at',
          station.fetched_at,
        );
        changed = true;
      }
      return changed;
    });
  }

  private applyConfigurationToCsvRow(
    row: Record<string, string>,
    columns: string[],
    configuration: StationConfiguration,
  ) {
    this.setCsvField(row, columns, 'id', String(configuration.station_id));
    this.setCsvField(
      row,
      columns,
      'station_id',
      String(configuration.station_id),
    );
    this.setCsvField(row, columns, 'station_name', configuration.station_name);
    this.setCsvField(
      row,
      columns,
      'river_name',
      configuration.river_name ?? '',
    );
    this.setCsvField(
      row,
      columns,
      'latitude',
      configuration.latitude === null ? '' : String(configuration.latitude),
    );
    this.setCsvField(
      row,
      columns,
      'longitude',
      configuration.longitude === null ? '' : String(configuration.longitude),
    );
    this.setCsvField(
      row,
      columns,
      'river_bed_elevation',
      configuration.elevation === null ? '' : String(configuration.elevation),
    );
    this.setCsvField(row, columns, 'district', configuration.district ?? '');
    this.setCsvField(
      row,
      columns,
      'description',
      configuration.description ?? '',
    );
    this.setCsvField(
      row,
      columns,
      'is_active',
      String(configuration.is_active),
    );
    this.setCsvField(
      row,
      columns,
      'metadata_updated_at',
      configuration.metadata_updated_at?.toISOString() ?? '',
    );
  }

  private setCsvField(
    row: Record<string, string>,
    columns: string[],
    field: string,
    value: string,
  ) {
    if (columns.includes(field)) row[field] = value;
  }

  private updateCsvDocument(
    update: (document: CsvDocument) => boolean,
  ): Promise<void> {
    const operation = this.csvWriteQueue.then(async () => {
      const document = await this.readCsvDocument();
      if (!update(document)) return;
      await mkdir(dirname(this.csvPath), { recursive: true });
      const temporary = `${this.csvPath}.${randomUUID()}.tmp`;
      try {
        const records = [...document.rows.entries()]
          .sort(([left], [right]) => left - right)
          .map(([, row]) => row);
        await writeFile(
          temporary,
          stringify(records, {
            header: true,
            columns: document.columns,
          }),
          'utf8',
        );
        await rename(temporary, this.csvPath);
      } catch (error) {
        try {
          await unlink(temporary);
        } catch (cleanupError) {
          if (!(
            cleanupError instanceof Error &&
            'code' in cleanupError &&
            cleanupError.code === 'ENOENT'
          )) {
            this.logger.error(
              'Could not remove temporary station CSV',
              cleanupError instanceof Error
                ? cleanupError.message
                : String(cleanupError),
            );
          }
        }
        throw error;
      }
    });
    this.csvWriteQueue = operation.catch(() => undefined);
    return operation;
  }
}
