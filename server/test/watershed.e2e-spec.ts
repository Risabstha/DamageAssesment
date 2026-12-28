import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthRepository } from '../src/auth/auth.repository.js';
import { EmailVerificationRepository } from '../src/auth/email-verification.repository.js';
import { getDataSourceToken } from '@nestjs/typeorm';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { DataSource } from 'typeorm';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { RoleEntity } from '../src/database/entities/role.entity.js';
import { SessionEntity } from '../src/database/entities/session.entity.js';
import { ReportEntity } from '../src/database/entities/report.entity.js';
import { createTestDatabase, closeTestDatabase, testAuthConfig, testRedisConfig, testRateLimits, testAuthProfiles } from './postgres.js';
import { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';
import { AUTH_CONFIG } from '../src/config/auth.config.js';
import { REDIS_CONFIG } from '../src/config/redis.config.js';
import { RedisStore } from '../src/config/redis.store.js';
import { PASSWORD_RESET_MAIL_TRANSPORT } from '../src/auth/password-reset-mail.service.js';
import { AuthService } from '../src/auth/auth.service.js';
import { createHash, createHmac, scryptSync } from 'node:crypto';
import { verify } from 'argon2';
import { RemoveUsernameUniqueness1796016600000 } from '../src/database/migrations/1796016600000-remove-username-uniqueness.js';
import { AnalysisService } from '../src/watershed/analysis.service.js';
import { StationService } from '../src/station/station.service.js';
import { ReportsService } from '../src/watershed/reports.service.js';

const { sessionTokens } = vi.hoisted(() => ({ sessionTokens: [] as string[] }));

vi.mock('node:crypto', async (importOriginal) => {
  const crypto = await importOriginal<typeof import('node:crypto')>();
  return {
    ...crypto,
    randomBytes: (size: number) => {
      const token = size === 32 ? sessionTokens.shift() : undefined;
      return token ? Buffer.from(token, 'hex') : crypto.randomBytes(size);
    },
  };
});

describe('watershed reports', () => {
  let app: INestApplication<App>;
  let database: DataSource;
  const verificationTokens = new Map<string, string>();
  const geometry = { type: 'Polygon', coordinates: [[[83, 28], [83.01, 28], [83.01, 28.01], [83, 28]]] };
  const results = { area_km2: 1.25, population: { total: 10 }, buildings: { total: 2 }, wards: { ward_count: 1 }, lulc: [] };
  const layers = {
    buildings: { limit: 30000, exceeded: false, footprints: { type: 'MultiPolygon', coordinates: [[[[83, 28], [83.001, 28], [83.001, 28.001], [83, 28]]]] } },
    wards: { limit: 300, exceeded: false, boundaries: { type: 'FeatureCollection', features: [] } },
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDataSourceToken()).useValue(database)
      .overrideProvider(AUTH_CONFIG).useValue(testAuthConfig)
      .overrideProvider(RateLimitService).useValue(testRateLimits)
      .overrideProvider(REDIS_CONFIG).useValue(testRedisConfig)
      .overrideProvider(RedisStore).useValue(testAuthProfiles)
      .overrideProvider(PASSWORD_RESET_MAIL_TRANSPORT).useValue({
        sendMail: async (options: { to: string; text: string }) => {
          const token = options.text.match(/\/verify-email\?token=([0-9a-f]{64})/)?.[1];
          if (!token) throw new Error('Test did not receive a verification token.');
          verificationTokens.set(options.to, token);
          return { accepted: [options.to], rejected: [] };
        },
      })
      .overrideProvider(AnalysisService)
      .useValue({
        validate: () => ({ toJSON: () => JSON.stringify(geometry) }),
        validateBoundaries: () => [{ toJSON: () => JSON.stringify(geometry) }],
        intersection: (boundaries: { toJSON: () => string }[]) => boundaries[0],
        analyze: () => ({ results, layers }),
        mapLayers: () => layers,
      })
      .overrideProvider(StationService)
      .useValue({ getStations: () => ({ stations: [], failed_station_ids: [] }) })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await closeTestDatabase(database);
    await app.close();
  });

  afterEach(() => {
    sessionTokens.length = 0;
  });

  async function confirm(email: string) {
    const token = verificationTokens.get(email);
    if (!token) throw new Error('Test did not receive a verification token.');
    await request(app.getHttpServer()).post('/api/auth/verify-email').send({ token }).expect(200);
  }

  async function signIn(agent: ReturnType<typeof request.agent>, email: string) {
    await confirm(email);
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
  }

  it('only creates admin-login sessions for admins and superadmins', async () => {
    const server = app.getHttpServer();
    const email = 'admin-login-role@example.com';
    await request(server).post('/api/auth/register').send({
      username: 'adminloginrole', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await confirm(email);
    const users = database.getRepository(UserEntity);
    const user = await users.findOneByOrFail({ email });
    const sessions = database.getRepository(SessionEntity);
    const denied = await request(server).post('/api/auth/login/admin')
      .send({ email, password: 'Password123' }).expect(403);
    expect(denied.headers['set-cookie']).toBeUndefined();
    expect(await sessions.countBy({ user_id: user.id })).toBe(0);
    await request(server).post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    const adminRole = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'admin' });
    await users.update(user.id, { role_id: adminRole.role_id });
    const admin = request.agent(server);
    const adminLogin = await admin.post('/api/auth/login/admin').send({ email, password: 'Password123' }).expect(200);
    expect(adminLogin.body).toMatchObject({ success: true, public_id: user.public_id, username: user.username, email, role: 'admin' });
    await admin.get('/api/user/list/1/10').expect(200);
    const superadmin = request.agent(server);
    const superLogin = await superadmin.post('/api/auth/login/admin').send({
      email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
    }).expect(200);
    expect(superLogin.body.role).toBe('superadmin');
    await superadmin.get('/api/user/list/1/10').expect(200);
  });

  it('rejects admin login if the role changes before session creation', async () => {
    const server = app.getHttpServer();
    const email = 'admin-login-demoted@example.com';
    await request(server).post('/api/auth/register').send({
      username: 'demotedadmin', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await confirm(email);
    const users = database.getRepository(UserEntity);
    const roles = database.getRepository(RoleEntity);
    const user = await users.findOneByOrFail({ email });
    await users.update(user.id, { role_id: (await roles.findOneByOrFail({ name: 'admin' })).role_id });
    const repository = app.get(AuthRepository);
    const createSession = repository.createSession.bind(repository);
    const spy = vi.spyOn(repository, 'createSession').mockImplementationOnce(async (...args) => {
      await users.update(user.id, { role_id: (await roles.findOneByOrFail({ name: 'user' })).role_id });
      return createSession(...args);
    });
    try {
      const response = await request(server).post('/api/auth/login/admin')
        .send({ email, password: 'Password123' }).expect(403);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await database.getRepository(SessionEntity).countBy({ user_id: user.id })).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps user and admin cookies, authentication, and logout independent', async () => {
    const server = app.getHttpServer();
    const agent = request.agent(server);
    const email = 'independent-sessions@example.com';
    await request(server).post('/api/auth/register').send({
      username: 'independent', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await confirm(email);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    const login = await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    expect(login.headers['set-cookie'][0]).toMatch(/^damage_assessment_session=/);
    await agent.get('/api/user/list/1/10').expect(401);
    const adminLogin = await agent.post('/api/auth/login/admin').send({
      email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
    }).expect(200);
    expect(adminLogin.headers['set-cookie'][0]).toMatch(/^damage_assessment_session_admin=/);
    const oldAdminCookie: string = adminLogin.headers['set-cookie'][0].split(';')[0];
    const admin = await database.getRepository(UserEntity).findOneByOrFail({ email: testAuthConfig.superadmin.email });
    await agent.get('/api/user/me').expect(200).expect({ id: user.public_id, username: user.username, email });
    await agent.get('/api/user/me/admin').expect(200)
      .expect({ id: admin.public_id, username: admin.username, email: admin.email, role: 'superadmin' });
    await agent.get('/api/user/me').expect(200).expect({ id: user.public_id, username: user.username, email });
    await agent.get('/api/user/list/1/10').expect(200);
    const adminLogout = await agent.post('/api/auth/logout/admin').expect(201);
    expect(adminLogout.headers['set-cookie'][0]).toMatch(/^damage_assessment_session_admin=;/);
    await request(server).get('/api/user/list/1/10').set('Cookie', oldAdminCookie).expect(401);
    await agent.get('/api/user/list/1/10').expect(401);
    await agent.get('/api/user/me').expect(200);
    await agent.post('/api/auth/login/admin').send({
      email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
    }).expect(200);
    const logout = await agent.post('/api/auth/logout').expect(201);
    expect(logout.headers['set-cookie'][0]).toMatch(/^damage_assessment_session=;/);
    const oldUserCookie: string = login.headers['set-cookie'][0].split(';')[0];
    await request(server).get('/api/user/me').set('Cookie', oldUserCookie).expect(401);
    await agent.get('/api/user/me').expect(401);
    await agent.get('/api/user/list/1/10').expect(200);
    await agent.get('/api/user/me/admin').expect(200)
      .expect({ id: admin.public_id, username: admin.username, email: admin.email, role: 'superadmin' });
  });

  it('provisions the configured superadmin once without resetting their credentials', async () => {
    const users = database.getRepository(UserEntity);
    const before = await users.findOneOrFail({
      where: { email: testAuthConfig.superadmin.email }, relations: { role: true },
    });
    expect(before.role.name).toBe('superadmin');
    await Promise.all([
      app.get(AuthService).onApplicationBootstrap(),
      app.get(AuthService).onApplicationBootstrap(),
    ]);
    const after = await users.findOneByOrFail({ id: before.id });
    expect(after.password_hash).toBe(before.password_hash);
    expect(after.salt).toBe(before.salt);
    expect(after.public_id).toBe(before.public_id);
    expect(await users.countBy({ email: testAuthConfig.superadmin.email })).toBe(1);
    await request(app.getHttpServer()).post('/api/auth/login')
      .send({
        email: testAuthConfig.superadmin.email,
        password: testAuthConfig.superadmin.password,
      }).expect(201).expect({ public_id: before.public_id, username: before.username, email: before.email, remainingAttempts: 5 });
  });

  it('refuses to promote an existing regular account during superadmin provisioning', async () => {
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'seedconflict', email: 'seedconflict@example.com',
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const users = database.getRepository(UserEntity);
    const before = await users.findOneByOrFail({ username: 'seedconflict' });
    await expect(app.get(AuthRepository).ensureSuperadmin({
      username: before.username, email: before.email,
      salt: 'a'.repeat(32), password_hash: 'b'.repeat(128),
    })).rejects.toThrow('Configured superadmin email conflicts with an existing non-superadmin account.');
    const after = await users.findOneOrFail({
      where: { id: before.id }, relations: { role: true },
    });
    expect(after.role.name).toBe('user');
    expect(after.password_hash).toBe(before.password_hash);
  });

  it('provisions a superadmin whose username is shared with a regular user', async () => {
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'sharedadmin', email: 'sharedregular@example.com',
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const seed = {
      username: 'sharedadmin', email: 'sharedsuperadmin@example.com',
      salt: 'a'.repeat(32), password_hash: 'b'.repeat(128),
    };
    await app.get(AuthRepository).ensureSuperadmin(seed);
    await app.get(AuthRepository).ensureSuperadmin(seed);
    const users = database.getRepository(UserEntity);
    expect(await users.countBy({ username: seed.username })).toBe(2);
    const regular = await users.findOneOrFail({
      where: { email: 'sharedregular@example.com' }, relations: { role: true },
    });
    const superadmin = await users.findOneOrFail({
      where: { email: seed.email }, relations: { role: true },
    });
    expect(regular.role.name).toBe('user');
    expect(superadmin.role.name).toBe('superadmin');
  });

  it('uses salt and pepper for passwords without a legacy hashing fallback', async () => {
    const server = app.getHttpServer();
    const password = 'Password123';
    await request(server).post('/api/auth/register').send({
      username: 'peppereduser', email: 'peppered@example.com', password, confirmPassword: password,
    }).expect(201);
    const users = database.getRepository(UserEntity);
    const peppered = await users.findOneByOrFail({ username: 'peppereduser' });
    const input = createHmac('sha256', testAuthConfig.pepper).update(password).digest();
    expect(peppered.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(Buffer.from(peppered.password_hash.split('$')[4], 'base64').toString('hex')).toBe(peppered.salt);
    expect(peppered.password_hash.length).toBeLessThanOrEqual(128);
    expect(await verify(peppered.password_hash, input)).toBe(true);
    expect(await verify(peppered.password_hash, password)).toBe(false);
    expect(await verify(peppered.password_hash, createHmac('sha256', 'wrong-test-pepper').update(password).digest())).toBe(false);
    await confirm(peppered.email);
    await request(server).post('/api/auth/login').send({ email: peppered.email, password }).expect(201);
    await request(server).post('/api/auth/register').send({
      username: 'pepperedother', email: 'pepperedother@example.com', password, confirmPassword: password,
    }).expect(201);
    const other = await users.findOneByOrFail({ email: 'pepperedother@example.com' });
    expect(other.salt).not.toBe(peppered.salt);
    expect(other.password_hash).not.toBe(peppered.password_hash);

    const salt = 'c'.repeat(32);
    const oldHash = scryptSync(password, salt, 64).toString('hex');
    const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'user' });
    const legacy = await users.save({
      username: 'legacylogin', email: 'legacylogin@example.com', salt,
      password_hash: oldHash, role_id: role.role_id,
    });
    await request(server).post('/api/auth/login')
      .send({ email: legacy.email, password }).expect(401);
    expect(await database.getRepository(SessionEntity).countBy({ user_id: legacy.id })).toBe(0);
  });

  it('returns stable, distinct public identities without exposing internal user IDs', async () => {
    const publicIds: string[] = [];
    for (const email of ['public1@example.com', 'public2@example.com']) {
      const agent = request.agent(app.getHttpServer());
      const registration = await agent.post('/api/auth/register').send({
        username: 'publicuser', email, password: 'Password123', confirmPassword: 'Password123',
        id: 999, public_id: '00000000-0000-4000-8000-000000000000',
      }).expect(201);
      const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
      expect(user.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(user.public_id).not.toBe('00000000-0000-4000-8000-000000000000');
      const identity = { public_id: user.public_id, username: user.username, email: user.email };
      expect(registration.body.success).toBe(true);
      await agent.get('/api/user/me').expect(200).expect({ id: null, username: null, email: null });
      await signIn(agent, email);
      await agent.get('/api/user/me').expect(200).expect({ id: user.public_id, username: user.username, email: user.email });
      await agent.post('/api/auth/logout').expect(201);
      await agent.get('/api/user/me').expect(200).expect({ id: null, username: null, email: null });
      await agent.post('/api/auth/login').send({ email, password: 'Password123' })
        .expect(201).expect({ ...identity, remainingAttempts: 5 });
      publicIds.push(user.public_id);
    }
    expect(publicIds[0]).not.toBe(publicIds[1]);
  });

  it('stores anonymous analyses without an owner and isolates reports between accounts', async () => {
    const anonymous = await request(app.getHttpServer()).post('/api/watershed/analyze')
      .send({ geometry, name: 'Anonymous analysis' }).expect(201);
    expect(anonymous.body.report_id).toBeNull();
    expect(anonymous.body.report_public_id).toBeNull();
    expect(anonymous.body.layers).toEqual(layers);
    const anonymousReport = await database.getRepository(ReportEntity).findOneByOrFail({ name: 'Anonymous analysis' });
    expect(anonymousReport).toMatchObject({ user_id: null, geometry, results, area_km2: 1.25 });
    expect(anonymousReport.results).not.toHaveProperty('layers');
    await request(app.getHttpServer()).post('/api/watershed/analyze')
      .set('Cookie', 'damage_assessment_session=invalid')
      .send({ geometry, name: 'Invalid session analysis' }).expect(201);
    expect((await database.getRepository(ReportEntity).findOneByOrFail({ name: 'Invalid session analysis' })).user_id).toBeNull();
    await request(app.getHttpServer()).get('/api/watershed/history/1/10').expect(401);
    await request(app.getHttpServer()).get(`/api/watershed/report/${anonymousReport.id}`).expect(401);

    const alice = request.agent(app.getHttpServer());
    await alice.post('/api/auth/register').send({
      username: 'alice', email: 'alice@example.com', password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await signIn(alice, 'alice@example.com');
    const aliceUser = await database.getRepository(UserEntity).findOneByOrFail({ email: 'alice@example.com' });
    await alice.get('/api/user/me').expect(200).expect({ id: aliceUser.public_id, username: 'alice', email: aliceUser.email });
    const saved = await alice.post('/api/watershed/analyze').send({ geometry, name: 'My watershed' }).expect(201);
    const numericId = saved.body.report_id as number;
    expect(numericId).toBeGreaterThan(0);
    const savedReport = await database.getRepository(ReportEntity).findOneByOrFail({ id: numericId });
    const id = savedReport.public_id;
    expect(saved.body.report_public_id).toBe(savedReport.public_id);
    expect(savedReport.public_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(saved.body.layers).toEqual(layers);
    expect(savedReport.results).toEqual(results);
    await alice.get(`/api/watershed/report/${id}/layers`).expect(200).expect(layers);
    const history = await alice.get('/api/watershed/history/1/10').expect(200);
    expect(history.body.reports).toHaveLength(1);
    expect(history.body.reports[0].id).toBe(savedReport.public_id);
    await alice.get(`/api/watershed/report/${anonymousReport.public_id}`).expect(404);
    await alice.get(`/api/watershed/report/${anonymousReport.public_id}/layers`).expect(404);
    await alice.post(`/api/watershed/report/${anonymousReport.public_id}/rename`).send({ name: 'Taken over' }).expect(404);
    await alice.delete(`/api/watershed/report/${anonymousReport.public_id}`).expect(404);
    await alice.get(`/api/watershed/report/${numericId}`).expect(400);
    await alice.get('/api/watershed/report/not-a-uuid').expect(400);
    await alice.get('/api/watershed/report/not-a-uuid/layers').expect(400);
    await alice.delete('/api/watershed/report/not-a-uuid').expect(400);
    await alice.post('/api/watershed/report/not-a-uuid/rename').send({ name: 'Renamed' }).expect(400);
    await alice.get('/api/watershed/report/00000000-0000-4000-8000-000000000000').expect(404);
    await alice.post(`/api/watershed/report/${id}/rename`).send({ name: 'Renamed' }).expect(201);
    const detail = await alice.get(`/api/watershed/report/${id}`).expect(200);
    expect(detail.body.name).toBe('Renamed');
    expect(detail.body.id).toBe(id);
    expect(detail.body.public_id).toBe(savedReport.public_id);
    expect(detail.body.geometry).toEqual(geometry);
    expect(detail.body.user_public_id).toBe(aliceUser.public_id);
    expect(detail.body).not.toHaveProperty('user_id');
    expect(detail.body).not.toHaveProperty('layers');

    const bob = request.agent(app.getHttpServer());
    await bob.post('/api/auth/register').send({
      username: 'alice', email: 'bobby@example.com', password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await signIn(bob, 'bobby@example.com');
    await bob.get(`/api/watershed/report/${id}`).expect(404);
    await bob.get(`/api/watershed/report/${id}/layers`).expect(404);
    await bob.post(`/api/watershed/report/${id}/rename`).send({ name: 'Taken over' }).expect(404);
    await bob.delete(`/api/watershed/report/${id}`).expect(404);
    await alice.delete(`/api/watershed/report/${id}`).expect(200);
    await alice.get(`/api/watershed/report/${id}`).expect(404);
    await alice.post('/api/auth/logout').expect(201);
    await alice.get('/api/user/me').expect(200).expect({ id: null, username: null, email: null });
    await alice.get('/api/watershed/history/1/10').expect(401);
    await alice.post('/api/auth/login').send({ email: 'alice@example.com', password: 'wrongpass' }).expect(401);
    await alice.post('/api/auth/login').send({ email: 'alice@example.com', password: 'Password123' }).expect(201);
  });

  it('paginates only the signed-in user reports, newest first, with empty and out-of-range pages', async () => {
    const agent = request.agent(app.getHttpServer());
    const email = 'history-pages@example.com';
    await agent.post('/api/auth/register').send({
      username: 'historypages', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await signIn(agent, email);
    const users = database.getRepository(UserEntity);
    const user = await users.findOneByOrFail({ email });
    const other = await users.findOneByOrFail({ email: testAuthConfig.superadmin.email });
    const reports = database.getRepository(ReportEntity);
    await reports.insert([
      ...Array.from({ length: 23 }, (_, index) => ({
        user_id: user.id, name: index === 0 ? '' : `History ${index}`,
        geometry, results: {}, area_km2: 1.25,
      })),
      { user_id: other.id, name: 'Other account', geometry, results: {}, area_km2: 2 },
    ]);
    const ordered = await reports.find({ where: { user_id: user.id }, order: { id: 'DESC' } });
    for (let page = 1; page <= 4; page++) {
      const response = await agent.get(`/api/watershed/history/${page}/10`).expect(200);
      expect(response.body).toMatchObject({ page, limit: 10, total: 23, totalPages: 3 });
      const expected = ordered.slice((page - 1) * 10, page * 10).map(report => ({
        id: report.public_id, name: report.name || `Report #${report.id}`, area_km2: report.area_km2,
        created_at: report.created_at.toISOString().slice(0, 19).replace('T', ' '),
      }));
      expect(response.body.reports).toEqual(expected);
    }
    const differentLimit = await agent.get('/api/watershed/history/2/7').expect(200);
    expect(differentLimit.body).toMatchObject({ page: 2, limit: 7, total: 23, totalPages: 4 });
    expect(differentLimit.body.reports.map((report: { id: string }) => report.id))
      .toEqual(ordered.slice(7, 14).map(report => report.public_id));
    await reports.delete({ user_id: user.id });
    await agent.get('/api/watershed/history/1/10').expect(200).expect({
      reports: [], page: 1, limit: 10, total: 0, totalPages: 0,
    });
    await agent.get('/api/watershed/history').expect(404);
  });

  it('rejects invalid history page and limit parameters before querying reports', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/register').send({
      username: 'invalidpages', email: 'invalid-history-pages@example.com',
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await signIn(agent, 'invalid-history-pages@example.com');
    const history = vi.spyOn(app.get(ReportsService), 'history');
    const rename = vi.spyOn(app.get(ReportsService), 'rename');
    try {
      for (const path of ['0/10', '-1/10', '1/0', '1/-10', 'abc/10', '1/1.5',
        '9007199254740992/10', '9007199254740991/2']) {
        await agent.get(`/api/watershed/history/${path}`).expect(400);
      }
      await agent.post('/api/watershed/report/00000000-0000-4000-8000-000000000000/rename').send({ name: 123 }).expect(400);
      expect(history).not.toHaveBeenCalled();
      expect(rename).not.toHaveBeenCalled();
    } finally { history.mockRestore(); rename.mockRestore(); }
  });

  it.each(['', 'damage_assessment_session=invalid', `damage_assessment_session=${'a'.repeat(64)}`])(
    'rejects unauthenticated access to private report routes with cookie %s',
    async (cookie) => {
      const server = app.getHttpServer();
      await request(server).get('/api/watershed/history/1/10').set('Cookie', cookie).expect(401);
      await request(server).get('/api/watershed/report/1').set('Cookie', cookie).expect(401);
      await request(server).get('/api/watershed/report/1/layers').set('Cookie', cookie).expect(401);
      await request(server).delete('/api/watershed/report/1').set('Cookie', cookie).expect(401);
      await request(server).post('/api/watershed/report/1/rename')
        .set('Cookie', cookie).send({ name: 'Renamed' }).expect(401);
    },
  );

  it('requires valid email, prevents duplicate accounts, and never grants a requested admin role', async () => {
    const server = app.getHttpServer();
    const credentials = { username: 'newuser', password: 'Password123', confirmPassword: 'Password123' };
    await request(server).post('/api/auth/register').send(credentials).expect(400);
    await request(server).post('/api/auth/register')
      .send({ ...credentials, email: 'invalid' }).expect(400);
    await request(server).post('/api/auth/register')
      .send({
        ...credentials, email: ' NewUser@Example.com ', role: 'superadmin',
        role_id: (await database.getRepository(RoleEntity).findOneByOrFail({ name: 'superadmin' })).role_id,
      }).expect(201);
    const user = await database.getRepository(UserEntity).findOneOrFail({
      where: { username: 'newuser' }, relations: { role: true },
    });
    expect(user.email).toBe('newuser@example.com');
    expect(user.role.name).toBe('user');
    expect(user.role_id).toBe(user.role.role_id);
    expect(user.password_hash).not.toBe(credentials.password);
    await request(server).post('/api/auth/register')
      .send({ ...credentials, email: 'other@example.com' }).expect(201);
    expect(await database.getRepository(UserEntity).countBy({ username: 'newuser' })).toBe(2);
    await confirm('other@example.com');
    await request(server).post('/api/auth/login')
      .send({ email: 'other@example.com', password: credentials.password }).expect(201);
    await request(server).post('/api/auth/register')
      .send({ ...credentials, username: 'anotheruser', email: 'NEWUSER@example.com' }).expect(409);
    expect(await database.getRepository(UserEntity).countBy({ username: 'anotheruser' })).toBe(0);
  });

  it('refuses to restore username uniqueness without deleting duplicate accounts', async () => {
    for (const email of ['rollbackduplicate1@example.com', 'rollbackduplicate2@example.com']) {
      await request(app.getHttpServer()).post('/api/auth/register').send({
        username: 'rollbackduplicate', email,
        password: 'Password123', confirmPassword: 'Password123',
      }).expect(201);
    }
    const runner = database.createQueryRunner();
    try {
      await expect(new RemoveUsernameUniqueness1796016600000().down(runner))
        .rejects.toThrow('Cannot restore username uniqueness while duplicate usernames exist.');
    } finally {
      await runner.release();
    }
    expect(await database.getRepository(UserEntity).countBy({ username: 'rollbackduplicate' })).toBe(2);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['missing confirmation', { confirmPassword: undefined }, 'All fields are required'],
    ['non-string username', { username: 42 }, 'All fields are required'],
    ['short username', { username: 'ab' }, 'Username must be between 3 and 50'],
    ['long username', { username: 'a'.repeat(51) }, 'Username must be between 3 and 50'],
    ['tab in username', { username: 'Test\tUser' }, 'Username can only contain'],
    ['short password', { password: 'Abcd123', confirmPassword: 'Abcd123' }, 'Password must be between 8 and 100'],
    ['long password', { password: `A1${'a'.repeat(255)}`, confirmPassword: `A1${'a'.repeat(255)}` }, 'Password must be between 8 and 100'],
    ['whitespace in password', { password: 'Password 123', confirmPassword: 'Password 123' }, 'cannot contain whitespace'],
    ['whitespace in confirmation', { confirmPassword: 'Password123 ' }, 'cannot contain whitespace'],
    ['mismatched confirmation', { confirmPassword: 'Password124' }, 'Passwords do not match'],
  ])('validates registration input: %s', async (_name, fields, message) => {
    const response = await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'Test User', email: 'validation@example.com',
      password: 'Password123', confirmPassword: 'Password123',
      ...fields,
    }).expect(400);
    expect(response.body.message).toContain(message);
  });

  it.each(['password123', 'PASSWORD123', 'PasswordOnly'])(
    'validates registration password strength for %s',
    async (password) => {
      const response = await request(app.getHttpServer()).post('/api/auth/register').send({
        username: 'Test User', email: 'validation@example.com', password, confirmPassword: password,
      }).expect(400);
      expect(response.body.message).toContain('uppercase letter, one lowercase letter and one number');
    },
  );

  it.each([3, 50])('accepts registration usernames with %i characters', async (length) => {
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'a'.repeat(length), email: `boundary${length}@example.com`,
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
  });

  it('normalizes usernames and emails and uses email-only login', async () => {
    const server = app.getHttpServer();
    const registration = await request(server).post('/api/auth/register').send({
      username: '  Test User_1  ', email: '  NORMALIZED@Example.com  ',
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email: 'normalized@example.com' });
    const identity = { public_id: user.public_id, username: 'Test User_1', email: user.email };
    expect(registration.body.success).toBe(true);
    await confirm(user.email);
    await request(server).post('/api/auth/login').send({
      email: '  Normalized@EXAMPLE.COM  ', password: 'Password123',
    }).expect(201).expect({ ...identity, remainingAttempts: 5 });
    await request(server).post('/api/auth/login').send({
      username: 'Test User_1', password: 'Password123',
    }).expect(400);
    await request(server).post('/api/auth/login').send({
      email: 'unknown@example.com', password: 'Password123',
    }).expect(401);
  });

  it.each([
    { email: 123, password: 'Password123' },
    { email: 'invalid', password: 'Password123' },
    { email: 'test@example.com', password: 123 },
    { email: 'test@example.com', password: '   ' },
  ])('validates login input %j', async (body) => {
    await request(app.getHttpServer()).post('/api/auth/login').send(body).expect(400);
  });

  it('rolls back user creation when verification token persistence fails', async () => {
    await expect(app.get(EmailVerificationRepository).createUser({
      username: 'rollbackuser', email: 'rollback@example.com',
      salt: 'a'.repeat(32), password_hash: 'b'.repeat(128),
    }, {
      token_hash: 'a'.repeat(65), expires_at: new Date(Date.now() + 60_000),
    })).rejects.toMatchObject({ driverError: { code: '22001' } });
    expect(await database.getRepository(UserEntity).countBy({ username: 'rollbackuser' })).toBe(0);
  });

  it('retries login session collisions without overwriting another user', async () => {
    const server = app.getHttpServer();
    const originalToken = '1'.repeat(64);
    const originalHash = createHash('sha256').update(originalToken).digest('hex');
    const owner = request.agent(server);
    await owner.post('/api/auth/register').send({
      username: 'collisionowner', email: 'collisionowner@example.com',
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await confirm('collisionowner@example.com');
    sessionTokens.push(originalToken);
    const originalLogin = await owner.post('/api/auth/login').send({
      email: 'collisionowner@example.com', password: 'Password123',
    }).expect(201);
    const sessions = database.getRepository(SessionEntity);
    const original = await sessions.findOneByOrFail({ token_hash: originalHash });

    const newcomer = request.agent(server);
    await newcomer.post('/api/auth/register').send({
      username: 'collisionnew', email: 'collisionnew@example.com',
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email: 'collisionnew@example.com' });
    await confirm(user.email);
    expect(await database.getRepository(UserEntity).countBy({ email: user.email })).toBe(1);
    expect(await sessions.countBy({ user_id: user.id })).toBe(0);

    const loginToken = '3'.repeat(64);
    sessionTokens.push(originalToken, loginToken);
    const identity = { public_id: user.public_id, username: user.username, email: user.email };
    await newcomer.post('/api/auth/login').send({ email: user.email, password: 'Password123' })
      .expect(201).expect({ ...identity, remainingAttempts: 5 });
    expect((await sessions.findOneByOrFail({
      token_hash: createHash('sha256').update(loginToken).digest('hex'),
    })).user_id).toBe(user.id);
    await newcomer.get('/api/user/me').expect(200).expect({ id: user.public_id, username: user.username, email: user.email });
    expect(await sessions.findOneByOrFail({ token_hash: originalHash })).toEqual(original);
    await owner.get('/api/user/me').expect(200).expect({ id: originalLogin.body.public_id, username: originalLogin.body.username, email: originalLogin.body.email });
    expect(sessionTokens).toHaveLength(0);
  });

  it('limits login session collision retries without setting cookies', async () => {
    const server = app.getHttpServer();
    const user = await database.getRepository(UserEntity).findOneByOrFail({
      email: testAuthConfig.superadmin.email,
    });
    const token = '4'.repeat(64);
    const hash = createHash('sha256').update(token).digest('hex');
    const sessions = database.getRepository(SessionEntity);
    await sessions.insert({ token_hash: hash, user_id: user.id, expires_at: new Date(Date.now() + 60_000) });
    const original = await sessions.findOneByOrFail({ token_hash: hash });
    const count = await sessions.countBy({ user_id: user.id });

    sessionTokens.push(token, token, token);
    const login = await request(server).post('/api/auth/login').send({
      email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
    }).expect(503);
    expect(login.headers['set-cookie']).toBeUndefined();
    expect(sessionTokens).toHaveLength(0);
    expect(await sessions.findOneByOrFail({ token_hash: hash })).toEqual(original);
    expect(await sessions.countBy({ user_id: user.id })).toBe(count);
  });

  it('does not retry duplicate account registration', async () => {
    sessionTokens.push('5'.repeat(64), '6'.repeat(64));
    const response = await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'duplicateseed', email: testAuthConfig.superadmin.email,
      password: 'Password123', confirmPassword: 'Password123',
    }).expect(409);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(sessionTokens).toEqual(['5'.repeat(64), '6'.repeat(64)]);
  });

  it('rejects an expired session on a guarded route', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/register')
      .send({
        username: 'expireduser', email: 'expired@example.com', password: 'Password123', confirmPassword: 'Password123',
      }).expect(201);
    await signIn(agent, 'expired@example.com');
    const user = await database.getRepository(UserEntity).findOneByOrFail({ username: 'expireduser' });
    await database.getRepository(SessionEntity).update(
      { user_id: user.id }, { expires_at: new Date(Date.now() - 1) },
    );

    await agent.get('/api/watershed/history/1/10').expect(401);
  });

  it('creates seven-day sessions and revokes only the current session', async () => {
    const server = app.getHttpServer();
    await request(server).post('/api/auth/register').send({
      username: 'sessionuser', email: 'sessionuser@example.com', password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await confirm('sessionuser@example.com');
    const started = Date.now();
    const login = await request(server).post('/api/auth/login').send({
      email: 'sessionuser@example.com', password: 'Password123',
    }).expect(201);
    const ended = Date.now();
    const cookies: unknown = login.headers['set-cookie'];
    if (!Array.isArray(cookies) || typeof cookies[0] !== 'string') {
      throw new Error('Login did not return a session cookie.');
    }
    const cookie = cookies[0].split(';')[0];
    expect(cookie).toMatch(/^damage_assessment_session=/);
    const token = cookie.slice('damage_assessment_session='.length);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const hash = createHash('sha256').update(token).digest('hex');
    const sessions = database.getRepository(SessionEntity);
    const session = await sessions.findOneByOrFail({ token_hash: hash });
    expect(session.token_hash).not.toBe(token);
    const lifetime = 7 * 24 * 60 * 60 * 1000;
    expect(session.expires_at.getTime()).toBeGreaterThanOrEqual(started + lifetime);
    expect(session.expires_at.getTime()).toBeLessThanOrEqual(ended + lifetime);

    const otherSession = request.agent(server);
    await otherSession.post('/api/auth/login').send({
      email: 'sessionuser@example.com', password: 'Password123',
    }).expect(201);
    const logout = await request(server).post('/api/auth/logout').set('Cookie', cookie).expect(201);
    const clearedCookies: unknown = logout.headers['set-cookie'];
    if (!Array.isArray(clearedCookies) || typeof clearedCookies[0] !== 'string') {
      throw new Error('Logout did not clear the session cookie.');
    }
    expect(clearedCookies[0]).toMatch(/^damage_assessment_session=;/);
    expect(await sessions.findOneBy({ token_hash: hash })).toBeNull();
    await request(server).get('/api/watershed/history/1/10').set('Cookie', cookie).expect(401);
    await otherSession.get('/api/watershed/history/1/10').expect(200);
  });

  it('runs registered cleanup every six hours and keeps active sessions', async () => {
    const job = app.get(SchedulerRegistry).getCronJob('expired-session-cleanup');
    const [first, second] = job.nextDates(2);
    expect(second.toMillis() - first.toMillis()).toBe(6 * 60 * 60 * 1000);
    expect(first.hour % 6).toBe(0);
    expect(first.minute).toBe(0);
    expect(first.second).toBe(0);
    const user = await database.getRepository(UserEntity).findOneByOrFail({
      email: testAuthConfig.superadmin.email,
    });
    const sessions = database.getRepository(SessionEntity);
    const expiredHash = 'd'.repeat(64);
    const boundaryHash = 'e'.repeat(64);
    const activeHash = 'f'.repeat(64);
    await sessions.save([
      { token_hash: expiredHash, user_id: user.id, expires_at: new Date(0) },
      { token_hash: boundaryHash, user_id: user.id, expires_at: new Date() },
      { token_hash: activeHash, user_id: user.id, expires_at: new Date(Date.now() + 60_000) },
    ]);
    await job.fireOnTick();
    expect(await sessions.findOneBy({ token_hash: expiredHash })).toBeNull();
    expect(await sessions.findOneBy({ token_hash: boundaryHash })).toBeNull();
    expect(await sessions.findOneBy({ token_hash: activeHash })).not.toBeNull();
  });

  it('rejects invalid river bounds through the API', async () => {
    await request(app.getHttpServer()).get('/api/watershed/river-streams').query({ bbox: '1,0,0,1' }).expect(400);
    await request(app.getHttpServer()).get('/api/watershed/river-streams/1/buffer').query({ distance: '10' }).expect(400);
  });

  describe('administrative reports', () => {
    let admin: ReturnType<typeof request.agent>;
    let superadmin: ReturnType<typeof request.agent>;
    let regular: ReturnType<typeof request.agent>;
    let owned: ReportEntity[];
    let protectedReport: ReportEntity;
    let anonymous: ReportEntity;

    beforeAll(async () => {
      const server = app.getHttpServer();
      admin = request.agent(server);
      superadmin = request.agent(server);
      regular = request.agent(server);
      for (const [agent, username, email] of [
        [admin, 'reportadmin', 'reportadmin@example.com'],
        [regular, 'reportuser', 'reportuser@example.com'],
      ] as const) {
        await agent.post('/api/auth/register').send({
          username, email, password: 'Password123', confirmPassword: 'Password123',
        }).expect(201);
        await signIn(agent, email);
      }
      const users = database.getRepository(UserEntity);
      const adminUser = await users.findOneByOrFail({ email: 'reportadmin@example.com' });
      const regularUser = await users.findOneByOrFail({ email: 'reportuser@example.com' });
      const adminRole = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'admin' });
      await users.update({ id: adminUser.id }, { role_id: adminRole.role_id });
      await admin.post('/api/auth/login/admin').send({ email: adminUser.email, password: 'Password123' }).expect(200);
      await superadmin.post('/api/auth/login/admin').send({
        email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
      }).expect(200);
      const superUser = await users.findOneByOrFail({ email: testAuthConfig.superadmin.email });
      const reports = database.getRepository(ReportEntity);
      owned = await reports.save([
        { user_id: regularUser.id, name: 'First report', geometry, results, area_km2: 1.25 },
        { user_id: regularUser.id, name: 'Second report', geometry, results, area_km2: 1.25 },
      ]);
      protectedReport = await reports.save({
        user_id: superUser.id, name: 'Protected report', geometry, results, area_km2: 1.25,
      });
      anonymous = await reports.save({
        user_id: null, name: 'Unowned report', geometry, results, area_km2: 1.25,
      });
    });

    it('limits full report listings and email searches to permitted owners', async () => {
      await request(app.getHttpServer()).get('/api/watershed/admin/reports/1/100').expect(401);
      await regular.get('/api/watershed/admin/reports/1/100').expect(401);
      const visible = await admin.get('/api/watershed/admin/reports/1/100').expect(200);
      expect(visible.body.reports.map((report: { id: string }) => report.id)).toContain(anonymous.public_id);
      expect(visible.body.reports.map((report: { id: string }) => report.id)).not.toContain(protectedReport.public_id);
      expect(visible.body.reports.find((report: { id: string }) => report.id === anonymous.public_id))
        .toMatchObject({ user_username: null, user_email: null, area_km2: 1.25 });
      expect(visible.body.reports.find((report: { id: string }) => report.id === owned[0].public_id))
        .toMatchObject({ user_username: 'reportuser', user_email: 'reportuser@example.com' });
      const all = await superadmin.get('/api/watershed/admin/reports/1/100').expect(200);
      expect(all.body.reports.map((report: { id: string }) => report.id)).toContain(protectedReport.public_id);
      const first = await admin.get('/api/watershed/admin/reports/by-email/1/1')
        .query({ email: ' REPORTUSER@EXAMPLE.COM ' }).expect(200);
      const second = await admin.get('/api/watershed/admin/reports/by-email/2/1')
        .query({ email: 'reportuser@example.com' }).expect(200);
      expect(first.body).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
      expect([first.body.reports[0].id, second.body.reports[0].id].sort((a: string, b: string) => a.localeCompare(b)))
        .toEqual(owned.map(report => report.public_id).sort((a, b) => a.localeCompare(b)));
      const regularUser = await database.getRepository(UserEntity).findOneByOrFail({ email: 'reportuser@example.com' });
      expect(first.body.reports[0]).toMatchObject({
        user_username: regularUser.username, user_email: regularUser.email,
        area_km2: 1.25,
      });
      expect(first.body.reports[0]).not.toHaveProperty('geometry');
      expect(first.body.reports[0]).not.toHaveProperty('results');
      expect(first.body.reports[0]).not.toHaveProperty('internal_id');
      expect(first.body.reports[0]).not.toHaveProperty('user_public_id');
      expect(Object.keys(first.body.reports[0])).toEqual(expect.arrayContaining([
        'id', 'user_username', 'user_email', 'name', 'area_km2', 'created_at',
      ]));
      const hidden = await admin.get('/api/watershed/admin/reports/by-email/1/10')
        .query({ email: testAuthConfig.superadmin.email }).expect(200);
      expect(hidden.body).toMatchObject({ reports: [], total: 0, totalPages: 0 });
      const revealed = await superadmin.get('/api/watershed/admin/reports/by-email/1/100')
        .query({ email: testAuthConfig.superadmin.email }).expect(200);
      expect(revealed.body.reports.map((report: { id: string }) => report.id)).toContain(protectedReport.public_id);
      await admin.get('/api/watershed/admin/reports/1/101').expect(400);
      await admin.get('/api/watershed/admin/reports/0/1').expect(400);
      await admin.get('/api/watershed/admin/reports/by-email/1/10').query({ email: 'invalid' }).expect(400);
      await admin.get('/api/watershed/admin/reports/by-email/1/10').expect(400);
    });

    it('returns details only for reports visible to the admin', async () => {
      const path = `/api/watershed/admin/report/${owned[0].public_id}`;
      await request(app.getHttpServer()).get(path).expect(401);
      await regular.get(path).expect(401);
      const detail = await admin.get(path).expect(200);
      expect(detail.body).toMatchObject({
        id: owned[0].public_id, user_username: 'reportuser',
        user_email: 'reportuser@example.com', geometry, results, area_km2: 1.25,
      });
      expect(detail.body).not.toHaveProperty('internal_id');
      await admin.get(`/api/watershed/admin/report/${anonymous.public_id}`).expect(200)
        .expect(({ body }) => expect(body).toMatchObject({ user_username: null, user_email: null, geometry, results }));
      const protectedPath = `/api/watershed/admin/report/${protectedReport.public_id}`;
      await admin.get(protectedPath).expect(404);
      await superadmin.get(protectedPath).expect(200)
        .expect(({ body }) => expect(body).toMatchObject({ id: protectedReport.public_id, geometry, results }));
      await admin.get('/api/watershed/admin/report/invalid').expect(400);
      await superadmin.get('/api/watershed/admin/report/00000000-0000-4000-8000-000000000000').expect(404);
    });

    it('restricts renaming and atomically deletes selected or all reports', async () => {
      const rename = `/api/watershed/admin/report/${protectedReport.public_id}/rename`;
      await request(app.getHttpServer()).delete('/api/watershed/admin/reports/all').expect(401);
      await admin.post(rename).send({ name: 'Changed report' }).expect(403);
      await regular.delete('/api/watershed/admin/reports/all').expect(401);
      await admin.delete('/api/watershed/admin/reports/all').expect(403);
      await admin.delete('/api/watershed/admin/reports/many').send({ ids: [owned[0].public_id] }).expect(403);
      await superadmin.post('/api/watershed/admin/report/invalid/rename').send({ name: 'Changed report' }).expect(400);
      await superadmin.post('/api/watershed/admin/report/00000000-0000-4000-8000-000000000000/rename')
        .send({ name: 'Changed report' }).expect(404);
      await superadmin.post(rename).send({ name: 'x' }).expect(400);
      await superadmin.post(rename).send({ name: ' Changed report ' }).expect(201)
        .expect({ success: true, name: 'Changed report' });
      expect((await database.getRepository(ReportEntity).findOneByOrFail({ public_id: protectedReport.public_id })).name)
        .toBe('Changed report');
      await superadmin.delete('/api/watershed/admin/reports/many').send({ ids: [] }).expect(400);
      await superadmin.delete('/api/watershed/admin/reports/many')
        .send({ ids: [owned[0].public_id, owned[0].public_id.toUpperCase()] }).expect(400);
      await superadmin.delete('/api/watershed/admin/reports/many').send({ ids: ['invalid'] }).expect(400);
      await superadmin.delete('/api/watershed/admin/reports/many')
        .send({ ids: [owned[0].public_id, '00000000-0000-4000-8000-000000000000'] }).expect(404);
      expect(await database.getRepository(ReportEntity).findOneBy({ public_id: owned[0].public_id })).not.toBeNull();
      await superadmin.delete('/api/watershed/admin/reports/many')
        .send({ ids: [owned[0].public_id, protectedReport.public_id] }).expect(200)
        .expect({ success: true, deleted: 2 });
      const regularUser = await database.getRepository(UserEntity).findOneByOrFail({ email: 'reportuser@example.com' });
      await superadmin.delete(`/api/user/${regularUser.public_id}`).expect(200);
      const remaining = await admin.get('/api/watershed/admin/reports/1/100').expect(200);
      expect(remaining.body.reports.find((report: { id: string }) => report.id === owned[1].public_id))
        .toMatchObject({ user_username: null, user_email: null });
      const count = await database.getRepository(ReportEntity).count();
      await superadmin.delete('/api/watershed/admin/reports/all').expect(200)
        .expect({ success: true, deleted: count });
      expect(await database.getRepository(ReportEntity).count()).toBe(0);
    });
  });

});
