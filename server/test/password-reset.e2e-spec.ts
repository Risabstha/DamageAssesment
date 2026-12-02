import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import type { App } from 'supertest/types.js';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type { SendMailOptions } from 'nodemailer';
import { createHmac, randomUUID, scryptSync } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { AppModule } from '../src/app.module.js';
import { AUTH_CONFIG } from '../src/config/auth.config.js';
import { PASSWORD_RESET_CONFIG } from '../src/auth/password-reset.config.js';
import { PASSWORD_RESET_MAIL_TRANSPORT } from '../src/auth/password-reset-mail.service.js';
import { PasswordResetStore } from '../src/auth/password-reset.store.js';
import { PasswordService } from '../src/auth/password.service.js';
import { AuthRepository } from '../src/auth/auth.repository.js';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { SessionEntity } from '../src/database/entities/session.entity.js';
import { AnalysisService } from '../src/watershed/analysis.service.js';
import { StationService } from '../src/station/station.service.js';
import { createTestDatabase, closeTestDatabase, testAuthConfig, testPasswordResetConfig, testRateLimits } from './postgres.js';
import { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';

describe('password reset', () => {
  let app: INestApplication<App>;
  let database: DataSource;
  let store: PasswordResetStore;
  const config = { ...testAuthConfig, pepper: `test-reset-${randomUUID()}` };
  const ownedKeys = new Set<string>();
  const messages: { to: string; text: string; subject: string }[] = [];
  let failMail = false;
  let failConfirmation = false;
  const sendMail = vi.fn(async (options: SendMailOptions) => {
    if (failMail || (failConfirmation && options.subject?.startsWith('Password changed'))) {
      throw new Error('Test mail delivery failure.');
    }
    if (typeof options.to !== 'string' || typeof options.text !== 'string' || typeof options.subject !== 'string') {
      throw new Error('Unexpected test email.');
    }
    messages.push({ to: options.to, text: options.text, subject: options.subject });
    return { accepted: ['test-recipient'], rejected: [], messageId: 'test-message' };
  });

  function keys(email: string): [string, string] {
    const hash = createHmac('sha256', config.pepper).update(`password-reset-email:${email}`).digest('hex');
    const prefix = `damage_assessment:password_reset:{${hash}}`;
    const result: [string, string] = [`${prefix}:otp`, `${prefix}:grant`];
    result.forEach(key => ownedKeys.add(key));
    return result;
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    const redis = process.env.RESET_TEST_REDIS_PORT
      ? { host: '127.0.0.1', port: Number(process.env.RESET_TEST_REDIS_PORT) }
      : {
        host: process.env.REDIS_HOST ?? '',
        port: Number(process.env.REDIS_PORT),
        password: process.env.REDIS_PASSWORD || undefined,
      };
    if (!redis.host || !Number.isInteger(redis.port) || redis.port < 1 || redis.port > 65535) {
      throw new Error('Password reset tests require a configured Redis connection.');
    }
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDataSourceToken()).useValue(database)
      .overrideProvider(AUTH_CONFIG).useValue(config)
      .overrideProvider(RateLimitService).useValue(testRateLimits)
      .overrideProvider(PASSWORD_RESET_CONFIG).useValue({ ...testPasswordResetConfig, redis })
      .overrideProvider(PASSWORD_RESET_MAIL_TRANSPORT).useValue({ sendMail })
      .overrideProvider(AnalysisService).useValue({})
      .overrideProvider(StationService)
      .useValue({ getStations: () => ({ stations: [], failed_station_ids: [] }) })
      .compile();
    app = module.createNestApplication();
    await app.init();
    store = app.get(PasswordResetStore);
  });

  afterEach(() => {
    failMail = false;
    failConfirmation = false;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    try {
      if (store?.client.isReady && ownedKeys.size) await store.client.del([...ownedKeys]);
    } finally {
      if (database) await closeTestDatabase(database);
      if (app) await app.close();
    }
  });

  async function register(email: string) {
    keys(email);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/register').send({
      username: 'resetuser', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const verification = messages.findLast(mail => mail.to === email && mail.subject.startsWith('Verify your email'));
    const token = verification?.text.match(/\/verify-email\?token=([0-9a-f]{64})/)?.[1];
    if (!token) throw new Error('Test did not receive a verification email.');
    await agent.post('/api/auth/verify-email').send({ token }).expect(200);
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    messages.splice(messages.indexOf(verification), 1);
    return agent;
  }

  async function issue(email: string): Promise<string> {
    keys(email);
    await request(app.getHttpServer()).post('/api/auth/forgetPassword').send({ email }).expect(200);
    const message = messages.findLast(mail => mail.to === email && mail.subject.startsWith('Password reset OTP'));
    const otp = message?.text.match(/code is (\d{6})/)?.[1];
    if (!otp) throw new Error('Test did not receive an OTP email.');
    return otp;
  }

  async function verify(email: string, otp: string): Promise<string> {
    const response = await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp }).expect(200);
    const token: unknown = response.body.resetToken;
    if (typeof token !== 'string') throw new Error('No reset token returned.');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(response.body.expiresIn).toBe(300);
    return token;
  }

  function resetBody(email: string, resetToken: string) {
    return { email, resetToken, newPassword: 'NewPassword456', confirmPassword: 'NewPassword456' };
  }

  it('resets with salt and pepper, revokes all user sessions and preserves other accounts', async () => {
    const email = 'reset-complete@example.com';
    const agent = await register(email);
    const second = request.agent(app.getHttpServer());
    await second.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    const other = await register('reset-other@example.com');
    const before = await database.getRepository(UserEntity).findOneByOrFail({ email });
    const otp = await issue(email);
    const [otpKey, grantKey] = keys(email);
    const raw = await store.client.get(otpKey);
    if (typeof raw !== 'string') throw new Error('OTP reservation was not stored.');
    const stored: unknown = JSON.parse(raw);
    expect(stored).toMatchObject({ otpHash: expect.stringMatching(/^[0-9a-f]{64}$/), attempts: 0 });
    expect(stored).not.toHaveProperty('otp');
    expect(raw).not.toContain(before.password_hash);
    expect(await store.client.ttl(otpKey)).toBeGreaterThanOrEqual(149);
    expect(await store.client.ttl(otpKey)).toBeLessThanOrEqual(150);
    const token = await verify(email.toUpperCase(), otp);
    expect(await store.client.exists(otpKey)).toBe(0);
    expect(await store.client.get(grantKey)).not.toContain(token);
    expect(await store.client.ttl(grantKey)).toBeGreaterThanOrEqual(299);
    await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp }).expect(401);
    await request(app.getHttpServer()).post('/api/auth/resetPassword')
      .send(resetBody('reset-other@example.com', token)).expect(401);
    await request(app.getHttpServer()).post('/api/auth/resetPassword')
      .send(resetBody(email, '0'.repeat(64))).expect(401);
    const reset = await agent.post('/api/auth/resetPassword').send(resetBody(email, token)).expect(200);
    expect(reset.body.notificationSent).toBe(true);
    expect(reset.headers['set-cookie']).toBeDefined();
    const after = await database.getRepository(UserEntity).findOneByOrFail({ email });
    expect(after.public_id).toBe(before.public_id);
    expect(after.salt).not.toBe(before.salt);
    expect(await app.get(PasswordService).matches('NewPassword456', after)).toBe(true);
    expect(await database.getRepository(SessionEntity).countBy({ user_id: after.id })).toBe(0);
    await agent.get('/api/watershed/history/1/10').expect(401);
    await second.get('/api/watershed/history/1/10').expect(401);
    await other.get('/api/watershed/history/1/10').expect(200);
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Password123' }).expect(401);
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'NewPassword456' }).expect(201);
    await request(app.getHttpServer()).post('/api/auth/resetPassword').send(resetBody(email, token)).expect(401);
  });

  it('hides account existence and reserves concurrent send/resend requests atomically', async () => {
    const email = 'reset-concurrent@example.com';
    const unknown = 'reset-unknown@example.com';
    await register(email);
    keys(unknown);
    const responses = await Promise.all([
      request(app.getHttpServer()).post('/api/auth/forgetPassword').send({ email }).expect(200),
      request(app.getHttpServer()).post('/api/auth/resendOTP').send({ email }).expect(200),
      request(app.getHttpServer()).post('/api/auth/forgetPassword').send({ email: unknown }).expect(200),
    ]);
    expect(responses[0].body).toEqual(responses[1].body);
    expect(responses[0].body).toEqual(responses[2].body);
    expect(messages.filter(mail => mail.to === email)).toHaveLength(1);
    expect(messages.some(mail => mail.to === unknown)).toBe(false);
    await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email: unknown, otp: '123456' }).expect(401);
  });

  it('resets unsupported scrypt passwords without enabling legacy login', async () => {
    const email = 'reset-scrypt@example.com';
    await register(email);
    const users = database.getRepository(UserEntity);
    const before = await users.findOneByOrFail({ email });
    const salt = 'c'.repeat(32);
    const input = createHmac('sha256', config.pepper).update('Password123').digest();
    await users.update(before.id, {
      salt, password_hash: scryptSync(input, salt, 64).toString('hex'),
    });
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Password123' }).expect(401);
    const token = await verify(email, await issue(email));
    await request(app.getHttpServer()).post('/api/auth/resetPassword').send(resetBody(email, token)).expect(200);
    const after = await users.findOneByOrFail({ email });
    expect(after.public_id).toBe(before.public_id);
    expect(after.password_hash).toMatch(/^\$argon2id\$/);
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'NewPassword456' }).expect(201);
  });

  it('locks after five mistakes without extending expiry and permits resend only after expiry', async () => {
    const email = 'reset-lock@example.com';
    await register(email);
    const otp = await issue(email);
    const key = keys(email)[0];
    await store.client.pExpire(key, 5000);
    const wrong = otp === '123456' ? '654321' : '123456';
    for (let attempt = 0; attempt < 4; attempt++) {
      await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp: wrong }).expect(401);
    }
    const locked = await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp: wrong }).expect(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    expect(await store.client.pTTL(key)).toBeLessThanOrEqual(5000);
    await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp }).expect(429);
    await request(app.getHttpServer()).post('/api/auth/resendOTP').send({ email }).expect(200);
    expect(messages.filter(mail => mail.to === email)).toHaveLength(1);
    await store.client.pExpire(key, 1);
    await setTimeout(20);
    await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp }).expect(401);
    await issue(email);
    expect(messages.filter(mail => mail.to === email)).toHaveLength(2);
  });

  it('allows only one concurrent OTP verification and one concurrent token consumption', async () => {
    const email = 'reset-once@example.com';
    await register(email);
    const otp = await issue(email);
    const verifications = await Promise.all([0, 1].map(() =>
      request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp })));
    expect(verifications.map(result => result.status).sort((a, b) => a - b)).toEqual([200, 401]);
    const token: unknown = verifications.find(result => result.status === 200)?.body.resetToken;
    if (typeof token !== 'string') throw new Error('No reset token returned.');
    const results = await Promise.all([0, 1].map(() =>
      request(app.getHttpServer()).post('/api/auth/resetPassword').send(resetBody(email, token))));
    expect(results.map(result => result.status).sort((a, b) => a - b)).toEqual([200, 401]);
  });

  it('validates input before consuming a grant and rejects unchanged passwords and expired grants', async () => {
    const email = 'reset-validation@example.com';
    await register(email);
    const token = await verify(email, await issue(email));
    for (const fields of [
      { newPassword: 'weak', confirmPassword: 'weak' },
      { confirmPassword: 'Different123' },
      { newPassword: 'New Password456', confirmPassword: 'New Password456' },
      { newPassword: 123 },
    ]) {
      await request(app.getHttpServer()).post('/api/auth/resetPassword')
        .send({ ...resetBody(email, token), ...fields }).expect(400);
    }
    expect(await store.client.exists(keys(email)[1])).toBe(1);
    await request(app.getHttpServer()).post('/api/auth/resetPassword')
      .send({ email, resetToken: token, newPassword: 'Password123', confirmPassword: 'Password123' }).expect(400);
    expect(await store.client.exists(keys(email)[1])).toBe(0);
    const expired = await verify(email, await issue(email));
    await store.client.pExpire(keys(email)[1], 1);
    await setTimeout(20);
    await request(app.getHttpServer()).post('/api/auth/resetPassword').send(resetBody(email, expired)).expect(401);
    await request(app.getHttpServer()).post('/api/auth/resetPassword')
      .send({ email, newPassword: 'NewPassword456', confirmPassword: 'NewPassword456' }).expect(400);
    await request(app.getHttpServer()).post('/api/auth/forgetPassword').send({ email: 123 }).expect(400);
    await request(app.getHttpServer()).post('/api/auth/verifyOTP').send({ email, otp: 123456 }).expect(400);
  });

  it('surfaces mail/Redis failures, permits retry after failed delivery and reports confirmation failure', async () => {
    const email = 'reset-delivery@example.com';
    await register(email);
    failMail = true;
    await request(app.getHttpServer()).post('/api/auth/forgetPassword').send({ email }).expect(503);
    expect(await store.client.exists(keys(email)[0])).toBe(0);
    failMail = false;
    vi.spyOn(store.client, 'eval').mockRejectedValueOnce(new Error('Test Redis outage.'));
    await request(app.getHttpServer()).post('/api/auth/forgetPassword').send({ email }).expect(503);
    const token = await verify(email, await issue(email));
    failConfirmation = true;
    const reset = await request(app.getHttpServer()).post('/api/auth/resetPassword').send(resetBody(email, token)).expect(200);
    expect(reset.body.notificationSent).toBe(false);
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'NewPassword456' }).expect(201);
  });

  it('invalidates grants for changed credentials and rejects an in-flight old-password login', async () => {
    const email = 'reset-race@example.com';
    await register(email);
    const token = await verify(email, await issue(email));
    const users = database.getRepository(UserEntity);
    const before = await users.findOneByOrFail({ email });
    const repository = app.get(AuthRepository);
    const createSession = repository.createSession.bind(repository);
    vi.spyOn(repository, 'createSession').mockImplementationOnce(async (id, session, expectedHash) => {
      await repository.resetPassword(id, before.password_hash, await app.get(PasswordService).createHash('NewPassword456'));
      await createSession(id, session, expectedHash);
    });
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Password123' }).expect(401);
    expect(await database.getRepository(SessionEntity).countBy({ user_id: before.id })).toBe(0);
    await request(app.getHttpServer()).post('/api/auth/resetPassword').send(resetBody(email, token)).expect(401);
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'NewPassword456' }).expect(201);
  });
});
