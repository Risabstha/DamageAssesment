import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import type { App } from 'supertest/types.js';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { ipKeyGenerator } from 'express-rate-limit';
import { AppModule } from '../src/app.module.js';
import { AUTH_CONFIG } from '../src/config/auth.config.js';
import { REDIS_CONFIG } from '../src/config/redis.config.js';
import { PASSWORD_RESET_MAIL_TRANSPORT } from '../src/auth/password-reset-mail.service.js';
import { RedisStore } from '../src/config/redis.store.js';
import { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';
import { AnalysisService } from '../src/watershed/analysis.service.js';
import { StationService } from '../src/station/station.service.js';
import { createTestDatabase, closeTestDatabase, testAuthConfig, testRedisConfig } from './postgres.js';

describe('user rate limits', () => {
  let app: INestApplication<App>;
  let database: DataSource;
  let store: RedisStore;
  let rates: RateLimitService;
  const config = { ...testAuthConfig, pepper: `test-rate-limit-${randomUUID()}` };
  const ownedKeys = new Set<string>();

  function key(category: string, identifier: string): string {
    const result = rates.key(category, identifier);
    ownedKeys.add(result);
    return result;
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    const redis = process.env.RESET_TEST_REDIS_PORT
      ? { host: '127.0.0.1', port: Number(process.env.RESET_TEST_REDIS_PORT) }
      : { host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT), password: process.env.REDIS_PASSWORD || undefined };
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDataSourceToken()).useValue(database)
      .overrideProvider(AUTH_CONFIG).useValue(config)
      .overrideProvider(REDIS_CONFIG).useValue({ ...testRedisConfig, redis })
      .overrideProvider(PASSWORD_RESET_MAIL_TRANSPORT).useValue({
        sendMail: async () => ({ accepted: ['test-recipient'], rejected: [] }),
      })
      .overrideProvider(AnalysisService).useValue({})
      .overrideProvider(StationService)
      .useValue({ getStations: () => ({ stations: [], failed_station_ids: [] }) })
      .compile();
    app = module.createNestApplication();
    await app.init();
    store = app.get(RedisStore);
    rates = app.get(RateLimitService);
  });

  beforeEach(() => {
    for (const category of ['user-login', 'user-register', 'user-forget-password', 'user-verify-email', 'user-resend-verification']) key(category, '127.0.0.1');
    key('account-login', config.superadmin.email);
  });

  it('enforces the profile update limit on authenticated requests', async () => {
    const agent = request.agent(app.getHttpServer());
    const login = await agent.post('/api/auth/login').send({
      email: config.superadmin.email, password: config.superadmin.password,
    }).expect(201);
    key('profile-update', login.body.public_id);
    for (let attempt = 0; attempt < 10; attempt++) {
      await agent.put('/api/user/update-profile').send({ username: `User ${attempt}` }).expect(200);
    }
    const response = await agent.put('/api/user/update-profile').send({ username: 'Blocked User' }).expect(429);
    expect(response.body.retryAfterSeconds).toBeGreaterThan(0);
    const user = await database.getRepository('UserEntity').findOneByOrFail({ public_id: login.body.public_id });
    expect(user.username).toBe('User 9');
  });

  it('enforces incorrect and successful password change limits on authenticated requests', async () => {
    const agent = request.agent(app.getHttpServer());
    const email = 'password-action-limits@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'Password User', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const users = database.getRepository('UserEntity');
    const user = await users.findOneByOrFail({ email });
    await users.update(user.id, { email_verified: true });
    for (const category of ['password-failure', 'password-success']) key(category, user.public_id);
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    for (let attempt = 0; attempt < 5; attempt++) {
      await agent.put('/api/user/update-password').send({
        currentPassword: 'incorrect', newPassword: 'NextPass123', confirmPassword: 'NextPass123',
      }).expect(attempt === 4 ? 429 : 401);
    }
    await store.client.del(key('password-failure', user.public_id));
    let password = 'Password123';
    for (let attempt = 0; attempt < 4; attempt++) {
      const next = `NewPassword${attempt}`;
      await agent.put('/api/user/update-password').send({
        currentPassword: password, newPassword: next, confirmPassword: next,
      }).expect(200);
      password = next;
      await agent.post('/api/auth/login').send({ email, password }).expect(201);
    }
    await agent.put('/api/user/update-password').send({
      currentPassword: password, newPassword: 'AnotherPass123', confirmPassword: 'AnotherPass123',
    }).expect(429);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    app.getHttpAdapter().getInstance().set('trust proxy', false);
    if (ownedKeys.size) await store.client.del([...ownedKeys]);
  });

  afterAll(async () => {
    if (database) await closeTestDatabase(database);
    if (app) await app.close();
  });

  it('applies the IP limiter to a configured method on a rate-limited path', async () => {
    await request(app.getHttpServer()).put('/api/auth/login').send({}).expect(404);
    expect(await store.client.get(key('user-login', ipKeyGenerator('127.0.0.1')))).toBe('1');
  });

  it('counts successful registration and rejects request 16 with headers, including path/IP spoofing variants', async () => {
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'rateregister', email: 'rateregister@example.com',
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    for (let attempt = 0; attempt < 14; attempt++) {
      await request(app.getHttpServer()).post('/api/auth/register')
        .set('X-Forwarded-For', `203.0.113.${attempt + 1}`).send({}).expect(400);
    }
    const response = await request(app.getHttpServer()).post('/API/AUTH/REGISTER/').send({}).expect(429);
    expect(response.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(response.body.retryAfterSeconds).toBeLessThanOrEqual(1800);
    expect(Number(response.headers['retry-after'])).toBe(response.body.retryAfterSeconds);
    expect(response.headers.ratelimit).toContain('remaining=0');
    expect(response.headers['ratelimit-policy']).toContain('15');
    expect(response.headers['x-ratelimit-limit']).toBeUndefined();
    await request(app.getHttpServer()).post('/api/auth/forgetPassword').send({ email: 123 }).expect(400);
    await request(app.getHttpServer()).get('/api/auth/me').expect(200);
  });

  it('shares the forgot-password bucket across all four routes and resets at expiry', async () => {
    const paths = ['forgetPassword', 'resendOTP', 'verifyOTP', 'resetPassword'];
    for (let attempt = 0; attempt < 15; attempt++) {
      await request(app.getHttpServer()).post(`/api/auth/${paths[attempt % paths.length]}`)
        .send({ email: 123 }).expect(400);
    }
    await request(app.getHttpServer()).post('/api/auth/resetPassword').send({ email: 123 }).expect(429);
    const bucket = key('user-forget-password', '127.0.0.1');
    expect(await store.client.pTTL(bucket)).toBeLessThanOrEqual(1_800_000);
    await store.client.pExpire(bucket, 1);
    await setTimeout(20);
    await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email: 123 }).expect(400);
    expect(await store.client.get(bucket)).toBe('1');
  });

  it('limits verification and resend independently by IP', async () => {
    for (const path of ['verify-email', 'resend-verification']) {
      for (let attempt = 0; attempt < 15; attempt++) {
        await request(app.getHttpServer()).post(`/api/auth/${path}`).send({}).expect(400);
      }
      const blocked = await request(app.getHttpServer()).post(`/api/auth/${path}`).send({}).expect(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    }
    await request(app.getHttpServer()).post('/api/auth/register').send({}).expect(400);
  });

  it('limits resend requests per normalized email without revealing account existence', async () => {
    const email = 'resend-rate-unknown@example.com';
    const bucket = key('verification-resend-email', email);
    const cooldown = key('verification-resend-cooldown', email);
    for (let attempt = 0; attempt < 5; attempt++) {
      await request(app.getHttpServer()).post('/api/auth/resend-verification')
        .send({ email: ` ${email.toUpperCase()} ` }).expect(200);
      await store.client.del(cooldown);
    }
    const blocked = await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(await store.client.pTTL(bucket)).toBeGreaterThan(0);
    await store.client.pExpire(bucket, 1);
    await setTimeout(20);
    await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(200);
  });

  it('shares an atomic verification cooldown between registration and resend', async () => {
    const email = 'registration-cooldown@example.com';
    const cooldown = key('verification-resend-cooldown', email);
    key('verification-resend-email', email);
    const body = { username: 'cooldownuser', email, password: 'Password123', confirmPassword: 'Password123' };
    await request(app.getHttpServer()).post('/api/auth/register').send(body).expect(201);
    const blocked = await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    await store.client.del(cooldown);
    const responses = await Promise.all([
      request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }),
      request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }),
    ]);
    expect(responses.map(response => response.status).sort((a, b) => a - b)).toEqual([200, 429]);
    expect(Number(responses.find(response => response.status === 429)?.headers['retry-after'])).toBeGreaterThan(0);
    await request(app.getHttpServer()).post('/api/auth/register').send(body).expect(409);
  });

  it('skips successful logins but blocks failed IP attempt 16 across different accounts', async () => {
    const credentials = { email: config.superadmin.email, password: config.superadmin.password };
    for (let attempt = 0; attempt < 16; attempt++) {
      await request(app.getHttpServer()).post('/api/auth/login').send(credentials).expect(201);
    }
    for (let attempt = 0; attempt < 15; attempt++) {
      const email = `unknown-rate-${attempt}@example.com`;
      key('account-login', email);
      await request(app.getHttpServer()).post('/api/auth/login')
        .send({ email, password: 'WrongPassword123' }).expect(401);
    }
    const response = await request(app.getHttpServer()).post('/api/auth/login').send(credentials).expect(429);
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(response.headers['retry-after'])).toBeLessThanOrEqual(600);
  });

  it('atomically locks an account on failure five, normalizes email and cannot clear or extend an active lock', async () => {
    const email = config.superadmin.email;
    const responses = await Promise.all(Array.from({ length: 5 }, () =>
      request(app.getHttpServer()).post('/api/auth/login')
        .send({ email: ` ${email.toUpperCase()} `, password: 'WrongPassword123' })));
    expect(responses.map(response => response.status).sort((a, b) => a - b)).toEqual([401, 401, 401, 401, 429]);
    expect(responses.map(response => response.body.remainingAttempts).sort((a, b) => a - b))
      .toEqual([0, 1, 2, 3, 4]);
    const accountKey = key('account-login', email);
    const before = await store.client.pTTL(accountKey);
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThanOrEqual(600_000);
    const response = await request(app.getHttpServer()).post('/api/auth/login').send({
      email, password: config.superadmin.password,
    }).expect(429);
    expect(response.body.remainingAttempts).toBe(0);
    expect(Number(response.headers['retry-after'])).toBe(response.body.retryAfterSeconds);
    expect((await rates.accountRateLimiter.clearFailedAttempts(email)).locked).toBe(true);
    const secondInstance = new RateLimitService(store, config);
    expect((await secondInstance.accountRateLimiter.isAccountLocked(email)).locked).toBe(true);
    expect(await store.client.pTTL(accountKey)).toBeLessThanOrEqual(before);
    await store.client.pExpire(accountKey, 1);
    await setTimeout(20);
    const unlocked = await request(app.getHttpServer()).post('/api/auth/login').send({
      email, password: config.superadmin.password,
    }).expect(201);
    expect(unlocked.body.remainingAttempts).toBe(5);
    expect((await rates.accountRateLimiter.isAccountLocked(email)).locked).toBe(false);
  });

  it('clears pre-lock account failures on a successful login', async () => {
    const email = config.superadmin.email;
    for (let attempt = 0; attempt < 4; attempt++) await rates.accountRateLimiter.recordFailedAttempt(email);
    const response = await request(app.getHttpServer()).post('/api/auth/login').send({
      email, password: config.superadmin.password,
    }).expect(201);
    expect(response.body.remainingAttempts).toBe(5);
    expect(await store.client.exists(key('account-login', email))).toBe(0);
    expect((await rates.accountRateLimiter.recordFailedAttempt(email)).remainingAttempts).toBe(4);
  });

  it('returns decreasing attempts for unknown emails without revealing account existence', async () => {
    const email = 'remaining-attempts-unknown@example.com';
    key('account-login', email);
    for (let attempt = 1; attempt <= 5; attempt++) {
      const response = await request(app.getHttpServer()).post('/api/auth/login')
        .send({ email, password: 'WrongPassword123' }).expect(attempt === 5 ? 429 : 401);
      expect(response.body.remainingAttempts).toBe(5 - attempt);
      if (attempt < 5) expect(response.body.message).toBe('Invalid email or password.');
    }
    const blocked = await request(app.getHttpServer()).post('/api/auth/login')
      .send({ email, password: 'WrongPassword123' }).expect(429);
    expect(blocked.body.remainingAttempts).toBe(0);
  });

  it('enforces all three user-action thresholds atomically, isolates users and preserves lock expiry', async () => {
    const actions = rates.userAccountActionRateLimiter;
    const policies = [
      { category: 'profile-update', limit: 10, duration: 10_800_000, record: actions.recordProfileUpdateSuccess, check: actions.isProfileUpdateLocked },
      { category: 'password-failure', limit: 5, duration: 900_000, record: actions.recordPasswordFailure, check: actions.isPasswordFailureLocked },
      { category: 'password-success', limit: 4, duration: 86_400_000, record: actions.recordPasswordSuccess, check: actions.isPasswordSuccessLocked },
    ];
    for (const policy of policies) {
      const userId = 'future-user';
      const bucket = key(policy.category, userId);
      key(policy.category, 'other-future-user');
      const results = await Promise.all(Array.from({ length: policy.limit }, () => policy.record(userId)));
      expect(results.filter(result => result.locked)).toHaveLength(1);
      expect((await policy.check(userId)).locked).toBe(true);
      expect((await policy.check('other-future-user')).locked).toBe(false);
      expect(await store.client.hGet(bucket, 'count')).toBe(String(policy.limit));
      const before = await store.client.pTTL(bucket);
      expect(before).toBeGreaterThan(policy.duration - 5000);
      expect(before).toBeLessThanOrEqual(policy.duration);
      expect((await policy.record(userId)).locked).toBe(true);
      expect(await store.client.pTTL(bucket)).toBeLessThanOrEqual(before);
      await store.client.pExpire(bucket, 1);
      await setTimeout(20);
      expect((await policy.check(userId)).locked).toBe(false);
    }
    await actions.recordPasswordFailure('future-user');
    await actions.clearPasswordFailures('future-user');
    expect(await store.client.exists(key('password-failure', 'future-user'))).toBe(0);
  });

  it('groups IPv6 addresses by /56 while keeping different IPv4 clients separate when a proxy is explicitly trusted', async () => {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
    for (let attempt = 0; attempt < 15; attempt++) {
      const ip = `2001:db8:abcd:${attempt.toString(16)}::1`;
      key('user-register', ipKeyGenerator(ip));
      await request(app.getHttpServer()).post('/api/auth/register')
        .set('X-Forwarded-For', ip).send({}).expect(400);
    }
    await request(app.getHttpServer()).post('/api/auth/register')
      .set('X-Forwarded-For', '2001:0db8:abcd:0011:0:0:0:1').send({}).expect(429);
    for (const ip of ['203.0.113.1', '203.0.113.2']) {
      key('user-register', ip);
      await request(app.getHttpServer()).post('/api/auth/register')
        .set('X-Forwarded-For', ip).send({}).expect(400);
    }
  });

  it('fails closed with HTTP 503 when Redis rate-limit storage fails', async () => {
    vi.spyOn(store.client, 'eval').mockRejectedValueOnce(new Error('Test Redis failure.'));
    const response = await request(app.getHttpServer()).post('/api/auth/register').send({}).expect(503);
    expect(response.body.message).toContain('Rate limiting is unavailable');
    await request(app.getHttpServer()).get('/api/auth/me').expect(200);
  });
});
