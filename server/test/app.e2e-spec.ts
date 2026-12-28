import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ServiceUnavailableException } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { StationService } from '../src/station/station.service.js';
import { getDataSourceToken } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { createTestDatabase, closeTestDatabase, testAuthConfig, testRedisConfig, testRateLimits, testAuthProfiles } from './postgres.js';
import { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';
import { AUTH_CONFIG } from '../src/config/auth.config.js';
import { REDIS_CONFIG } from '../src/config/redis.config.js';
import { RedisStore } from '../src/config/redis.store.js';
import { PASSWORD_RESET_MAIL_TRANSPORT } from '../src/auth/password-reset-mail.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let database: DataSource;

  beforeEach(async () => {
    database = await createTestDatabase();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDataSourceToken()).useValue(database)
      .overrideProvider(AUTH_CONFIG).useValue(testAuthConfig)
      .overrideProvider(RateLimitService).useValue(testRateLimits)
      .overrideProvider(REDIS_CONFIG).useValue(testRedisConfig)
      .overrideProvider(RedisStore).useValue(testAuthProfiles)
      .overrideProvider(PASSWORD_RESET_MAIL_TRANSPORT).useValue({})
      .overrideProvider(StationService).useValue({
        getStations: () => ({ stations: [], failed_station_ids: [], expected_station_count: 5 }),
      }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('serves public station data under station, not watershed', async () => {
    await request(app.getHttpServer())
      .get('/api/station/hydrology-stations')
      .expect('Cache-Control', 'no-store')
      .expect(200)
      .expect({ stations: [], failed_station_ids: [], expected_station_count: 5 });
    await request(app.getHttpServer()).get('/api/watershed/hydrology-stations').expect(404);
  });

  it('preserves HTTP 503 when station data is unavailable', async () => {
    vi.spyOn(app.get(StationService), 'getStations').mockImplementation(() => {
      throw new ServiceUnavailableException('Hydrology station data is not available yet.');
    });
    await request(app.getHttpServer()).get('/api/station/hydrology-stations')
      .expect(503)
      .expect(response => {
        expect(response.body.message).toBe('Hydrology station data is not available yet.');
      });
  });

  afterEach(async () => {
    await closeTestDatabase(database);
    await app.close();
  });
});


