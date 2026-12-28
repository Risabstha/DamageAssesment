import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { SendMailOptions } from 'nodemailer';
import type { DataSource } from 'typeorm';
import { createHash } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { AUTH_CONFIG } from '../src/config/auth.config.js';
import { REDIS_CONFIG } from '../src/config/redis.config.js';
import { PASSWORD_RESET_MAIL_TRANSPORT } from '../src/auth/password-reset-mail.service.js';
import { RedisStore } from '../src/config/redis.store.js';
import { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';
import { AuthService } from '../src/auth/auth.service.js';
import { EmailVerificationService } from '../src/auth/email-verification.service.js';
import { EmailVerificationRepository } from '../src/auth/email-verification.repository.js';
import { PasswordResetService } from '../src/auth/password-reset.service.js';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { SessionEntity } from '../src/database/entities/session.entity.js';
import { EmailVerificationTokenEntity } from '../src/database/entities/email-verification-token.entity.js';
import { AddEmailVerification1796018400000 } from '../src/database/migrations/1796018400000-add-email-verification.js';
import { AnalysisService } from '../src/watershed/analysis.service.js';
import { StationService } from '../src/station/station.service.js';
import { createTestDatabase, closeTestDatabase, testAuthConfig, testRedisConfig, testRateLimits, testAuthProfiles } from './postgres.js';

describe('email verification', () => {
  let app: INestApplication<App>;
  let database: DataSource;
  const messages: { to: string; text: string }[] = [];
  let failMail = false;
  const sendMail = vi.fn(async (options: SendMailOptions) => {
    if (failMail) throw new Error('test delivery failure');
    if (typeof options.to !== 'string' || typeof options.text !== 'string') throw new Error('Invalid test email.');
    messages.push({ to: options.to, text: options.text });
    return { accepted: [options.to], rejected: [] };
  });
  const credentials = (email: string) => ({
    username: 'verifyuser', email, password: 'Password123', confirmPassword: 'Password123',
  });
  const tokenFor = (email: string) => {
    const text = messages.findLast(message => message.to === email)?.text;
    const token = text?.match(/\/verify-email\?token=([0-9a-f]{64})/)?.[1];
    if (!token) throw new Error('Verification test email was not sent.');
    return token;
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDataSourceToken()).useValue(database)
      .overrideProvider(AUTH_CONFIG).useValue(testAuthConfig)
      .overrideProvider(RateLimitService).useValue(testRateLimits)
      .overrideProvider(REDIS_CONFIG).useValue(testRedisConfig)
      .overrideProvider(RedisStore).useValue(testAuthProfiles)
      .overrideProvider(PASSWORD_RESET_MAIL_TRANSPORT).useValue({ sendMail })
      .overrideProvider(AnalysisService).useValue({})
      .overrideProvider(StationService).useValue({ getStations: () => ({ stations: [], failed_station_ids: [] }) })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(() => { failMail = false; });
  afterAll(async () => {
    if (database) await closeTestDatabase(database);
    if (app) await app.close();
  });

  it('rejects invalid authentication inputs before calling services', async () => {
    const auth = app.get(AuthService);
    const verification = app.get(EmailVerificationService);
    const reset = app.get(PasswordResetService);
    const spies = [
      vi.spyOn(auth, 'register'), vi.spyOn(auth, 'login'),
      vi.spyOn(verification, 'verify'), vi.spyOn(verification, 'resend'),
      vi.spyOn(reset, 'requestOTP'), vi.spyOn(reset, 'verify'), vi.spyOn(reset, 'reset'),
    ];
    try {
      for (const [path, body] of [
        ['register', {}], ['login', {}], ['verify-email', { token: 'invalid' }],
        ['resend-verification', {}], ['forgetPassword', {}], ['resendOTP', {}],
        ['verifyOTP', { email: 'test@example.com', otp: 'bad' }],
        ['resetPassword', { email: 'test@example.com', resetToken: 'bad' }],
      ] as const) {
        await request(app.getHttpServer()).post(`/api/auth/${path}`).send(body).expect(400);
      }
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally { spies.forEach(spy => spy.mockRestore()); }
  });

  it('creates an unverified account with a hashed expiring token and only permits login after confirmation', async () => {
    const email = 'verify-flow@example.com';
    const agent = request.agent(app.getHttpServer());
    const registration = await agent.post('/api/auth/register').send(credentials(email)).expect(201);
    expect(registration.headers['set-cookie']).toBeUndefined();
    await agent.get('/api/user/me').expect(401);
    await request(app.getHttpServer()).get('/api/user/me')
      .set('Cookie', 'damage_assessment_session=invalid').expect(401);
    await agent.get('/api/user/me').expect(200).expect({ id: null, username: null, email: null });
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    expect(user.email_verified).toBe(false);
    expect(await database.getRepository(SessionEntity).countBy({ user_id: user.id })).toBe(0);
    const token = tokenFor(email);
    const stored = await database.getRepository(EmailVerificationTokenEntity).findOneByOrFail({ user_id: user.id });
    expect(stored.token_hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(stored.token_hash).not.toBe(token);
    expect(stored.used_at).toBeNull();
    expect(stored.expires_at.getTime() - stored.created_at.getTime()).toBeGreaterThan(1_790_000);
    expect(stored.expires_at.getTime() - stored.created_at.getTime()).toBeLessThanOrEqual(1_800_000);
    await agent.post('/api/auth/login').send({ email, password: 'incorrect' }).expect(401);
    const sent = messages.length;
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(403)
      .expect(({ body }) => expect(body.code).toBe('EMAIL_UNVERIFIED'));
    expect(messages).toHaveLength(sent);
    await agent.post('/api/auth/verify-email').send({ token }).expect(200);
    expect((await database.getRepository(UserEntity).findOneByOrFail({ id: user.id })).email_verified).toBe(true);
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: user.id })).toBe(0);
    await agent.post('/api/auth/verify-email').send({ token }).expect(400);
    await agent.get('/api/user/me').expect(200).expect({ id: null, username: null, email: null });
    await agent.post('/api/auth/login').send({ email: email.toUpperCase(), password: 'Password123' }).expect(201)
      .expect(({ body }) => expect(body.email).toBe(email));
    await agent.get('/api/user/me').expect(200).expect({ id: user.public_id, username: user.username, email });
    await agent.get('/api/user/me').expect(200).expect({ id: user.public_id, username: user.username, email });
    await agent.post('/api/auth/logout').expect(201);
    await agent.get('/api/user/me').expect(200).expect({ id: null, username: null, email: null });
    await agent.get('/api/user/me').expect(401);
  });

  it('distinguishes expired and invalid links and atomically consumes a token only once', async () => {
    const email = 'verify-concurrent@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send(credentials(email)).expect(201);
    const old = tokenFor(email);
    const hash = createHash('sha256').update(old).digest('hex');
    await database.getRepository(EmailVerificationTokenEntity).update({ token_hash: hash }, { expires_at: new Date(Date.now() - 1) });
    const expired = await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: old }).expect(400);
    expect(expired.body.code).toBe('VERIFICATION_EXPIRED');
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ token_hash: hash })).toBe(1);
    const invalid = await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: '0'.repeat(64) }).expect(400);
    expect(invalid.body.code).toBe('VERIFICATION_INVALID');
    await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: 123 }).expect(400);
    await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(200);
    const token = tokenFor(email);
    expect(token).not.toBe(old);
    const responses = await Promise.all([
      request(app.getHttpServer()).post('/api/auth/verify-email').send({ token }),
      request(app.getHttpServer()).post('/api/auth/verify-email').send({ token }),
    ]);
    expect(responses.map(response => response.status).sort((a, b) => a - b)).toEqual([200, 400]);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: user.id })).toBe(0);
  });

  it('invalidates old links on resend and gives the same response for unknown or verified accounts', async () => {
    const email = 'verify-resend@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send(credentials(email)).expect(201);
    const old = tokenFor(email);
    const response = await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email: email.toUpperCase() }).expect(200);
    expect(response.body.message).toBe('If this email belongs to an unverified account, a verification email may have been sent. Check your inbox or try again later.');
    const current = tokenFor(email);
    expect(current).not.toBe(old);
    await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: old }).expect(400);
    const otherEmail = 'verify-other@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send(credentials(otherEmail)).expect(201);
    const other = await database.getRepository(UserEntity).findOneByOrFail({ email: otherEmail });
    await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: current }).expect(200);
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: other.id })).toBe(1);
    const count = messages.length;
    const verified = await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(200);
    const unknown = await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email: 'unknown@example.com' }).expect(200);
    expect(verified.body).toEqual(response.body);
    expect(unknown.body).toEqual(response.body);
    expect(messages).toHaveLength(count);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: user.id })).toBe(0);
  });

  it('rejects re-registration of an unverified email without changing the user or token', async () => {
    const email = 'verify-reregister@example.com';
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/register').send(credentials(email)).expect(201);
    const original = tokenFor(email);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    const oldHash = createHash('sha256').update(original).digest('hex');
    const originalRecord = await database.getRepository(EmailVerificationTokenEntity).findOneByOrFail({ token_hash: oldHash });
    const sent = messages.length;
    const duplicate = await agent.post('/api/auth/register').send({
      username: 'differentuser', email: ` ${email.toUpperCase()} `,
      password: 'Different123', confirmPassword: 'Different123',
    }).expect(409);
    expect(duplicate.body.code).toBe('EMAIL_UNVERIFIED');
    expect(messages).toHaveLength(sent);
    expect(await database.getRepository(UserEntity).countBy({ email })).toBe(1);
    const unchanged = await database.getRepository(UserEntity).findOneByOrFail({ email });
    expect(unchanged).toMatchObject({ id: user.id, username: user.username, password_hash: user.password_hash, salt: user.salt });
    const oldRecord = await database.getRepository(EmailVerificationTokenEntity).findOneByOrFail({ token_hash: oldHash });
    expect(oldRecord.used_at).toBeNull();
    expect(oldRecord.expires_at).toEqual(originalRecord.expires_at);
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: user.id })).toBe(1);
    await agent.post('/api/auth/verify-email').send({ token: original }).expect(200);
    await agent.post('/api/auth/login').send({ email, password: 'Different123' }).expect(401);
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    await agent.post('/api/auth/register').send(credentials(email)).expect(409);
    expect(messages).toHaveLength(sent);
  });

  it('rejects a competing registration and leaves one usable verification token', async () => {
    const email = 'verify-registration-race@example.com';
    const lookup = vi.spyOn(app.get(EmailVerificationRepository), 'findUser')
      .mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    let responses;
    try {
      responses = await Promise.all([
        request(app.getHttpServer()).post('/api/auth/register').send(credentials(email)),
        request(app.getHttpServer()).post('/api/auth/register').send(credentials(email)),
      ]);
    } finally { lookup.mockRestore(); }
    expect(responses.map(response => response.status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(responses.find(response => response.status === 409)?.body.code).toBe('EMAIL_UNVERIFIED');
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    expect(await database.getRepository(UserEntity).countBy({ email })).toBe(1);
    const tokens = await database.getRepository(EmailVerificationTokenEntity).findBy({ user_id: user.id });
    expect(tokens).toHaveLength(1);
    expect(tokens.filter(token => token.used_at === null)).toHaveLength(1);
    const active = tokens.find(token => token.used_at === null);
    const sentTokens = messages.filter(message => message.to === email)
      .map(message => message.text.match(/\/verify-email\?token=([0-9a-f]{64})/)?.[1]);
    expect(sentTokens).toHaveLength(1);
    const usable = sentTokens.find(token => token && createHash('sha256').update(token).digest('hex') === active?.token_hash);
    expect(usable).toBeDefined();
    await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: usable }).expect(200);
  });

  it('serializes a resend racing with verification', async () => {
    const email = 'verify-race@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send(credentials(email)).expect(201);
    const original = tokenFor(email);
    const [verification, resend] = await Promise.all([
      request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: original }),
      request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }),
    ]);
    expect(resend.status).toBe(200);
    if (verification.status === 400) {
      expect(tokenFor(email)).not.toBe(original);
      await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: tokenFor(email) }).expect(200);
    } else {
      expect(verification.status).toBe(200);
      expect(tokenFor(email)).toBe(original);
    }
    expect((await database.getRepository(UserEntity).findOneByOrFail({ email })).email_verified).toBe(true);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: user.id })).toBe(0);
    await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: original }).expect(400);
  });

  it('reports registration mail failure and supports retry without exposing resend delivery failures', async () => {
    const email = 'verify-mail-failure@example.com';
    failMail = true;
    const failed = await request(app.getHttpServer()).post('/api/auth/register').send(credentials(email)).expect(503);
    expect(failed.body.message).toContain('Verification email could not be sent');
    const known = await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(200);
    const unknown = await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email: 'missing-mail@example.com' }).expect(200);
    expect(known.body).toEqual(unknown.body);
    failMail = false;
    await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(200);
    await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token: tokenFor(email) }).expect(200);
  });

  it('migrates existing users as verified while defaulting new accounts to unverified', async () => {
    const legacy = await createTestDatabase();
    const runner = legacy.createQueryRunner();
    try {
      const migration = new AddEmailVerification1796018400000();
      await migration.down(runner);
      const schema = legacy.options.type === 'postgres' ? legacy.options.schema : undefined;
      if (!schema?.startsWith('test_')) throw new Error('Expected isolated test schema.');
      const prefix = `"${schema}"`;
      await legacy.query(`INSERT INTO ${prefix}.users (username, email, salt, password_hash, role_id)
        SELECT 'legacy', 'legacy@example.com', 'salt', 'hash', role_id FROM ${prefix}.roles WHERE name = 'user'`);
      await migration.up(runner);
      await legacy.query(`INSERT INTO ${prefix}.users (username, email, salt, password_hash, role_id)
        SELECT 'new', 'new@example.com', 'salt', 'hash', role_id FROM ${prefix}.roles WHERE name = 'user'`);
      const rows: { email: string; email_verified: boolean }[] = await legacy.query(
        `SELECT email, email_verified FROM ${prefix}.users ORDER BY email`,
      );
      expect(rows).toEqual([{ email: 'legacy@example.com', email_verified: true }, { email: 'new@example.com', email_verified: false }]);
    } finally { await runner.release(); await closeTestDatabase(legacy); }
  });
});
