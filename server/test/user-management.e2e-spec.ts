import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { In } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { AUTH_CONFIG } from '../src/config/auth.config.js';
import { REDIS_CONFIG } from '../src/config/redis.config.js';
import { PASSWORD_RESET_MAIL_TRANSPORT } from '../src/auth/password-reset-mail.service.js';
import { RedisStore } from '../src/config/redis.store.js';
import { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { UserRepository } from '../src/user/user.repository.js';
import { SessionEntity } from '../src/database/entities/session.entity.js';
import { RoleEntity } from '../src/database/entities/role.entity.js';
import { ReportEntity } from '../src/database/entities/report.entity.js';
import { EmailVerificationTokenEntity } from '../src/database/entities/email-verification-token.entity.js';
import { AnalysisService } from '../src/watershed/analysis.service.js';
import { StationService } from '../src/station/station.service.js';
import { createTestDatabase, closeTestDatabase, testAuthConfig, testRedisConfig, testRateLimits, testAuthProfiles } from './postgres.js';

describe('user management', () => {
  let app: INestApplication;
  let database: DataSource;
  const unlocked = { locked: false, retryAfterSeconds: 0 };
  const actions = {
    isProfileUpdateLocked: vi.fn().mockResolvedValue(unlocked),
    recordProfileUpdateSuccess: vi.fn().mockResolvedValue(unlocked),
    isPasswordFailureLocked: vi.fn().mockResolvedValue(unlocked),
    isPasswordSuccessLocked: vi.fn().mockResolvedValue(unlocked),
    recordPasswordFailure: vi.fn().mockResolvedValue({ ...unlocked, remainingAttempts: 4 }),
    recordPasswordSuccess: vi.fn().mockResolvedValue(unlocked),
    clearPasswordFailures: vi.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDataSourceToken()).useValue(database)
      .overrideProvider(AUTH_CONFIG).useValue(testAuthConfig)
      .overrideProvider(RateLimitService).useValue({ ...testRateLimits, userAccountActionRateLimiter: actions })
      .overrideProvider(REDIS_CONFIG).useValue(testRedisConfig)
      .overrideProvider(RedisStore).useValue(testAuthProfiles)
      .overrideProvider(PASSWORD_RESET_MAIL_TRANSPORT).useValue({ sendMail: async () => ({ accepted: ['test'], rejected: [] }) })
      .overrideProvider(AnalysisService).useValue({})
      .overrideProvider(StationService).useValue({ getStations: () => ({ stations: [], failed_station_ids: [] }) })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (database) await closeTestDatabase(database);
    if (app) await app.close();
  });


  it('updates, verifies, lists and deletes users while protecting the bootstrap account', async () => {
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login/admin').send({
      email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
    }).expect(200);
    const email = 'managed@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'Managed User', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const target = await database.getRepository(UserEntity).findOneByOrFail({ email });
    const configured = await database.getRepository(UserEntity).findOneByOrFail({ email: testAuthConfig.superadmin.email });
    await admin.put(`/api/user/${configured.public_id}`).send({ role: 'user' }).expect(403);
    await admin.delete(`/api/user/${configured.public_id}`).expect(403);
    await admin.get('/api/user/unverified/1/10').expect(200).expect(({ body }) => {
      expect(body.total).toBe(1);
      expect(body.users).toEqual([expect.objectContaining({ id: target.public_id, email_verified: false })]);
      expect(body.users[0]).not.toHaveProperty('password_hash');
    });
    await admin.put(`/api/user/${target.public_id}`).send({ username: 'New Name', role: 'admin' }).expect(200);
    await request(app.getHttpServer()).post('/api/auth/resend-verification').send({ email }).expect(200);
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: target.id })).toBe(2);
    await admin.put(`/api/user/${target.public_id}/verify`).expect(200);
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: target.id })).toBe(0);
    await admin.put(`/api/user/${target.public_id}/verify`).expect(200);
    const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'admin' });
    expect(await database.getRepository(UserEntity).findOneByOrFail({ id: target.id }))
      .toMatchObject({ username: 'New Name', role_id: role.role_id, email_verified: true });
    await admin.get('/api/user/role/admin/1/10').expect(200).expect(({ body }) => {
      expect(body.total).toBe(1);
      expect(body.users).toHaveLength(1);
    });
    const queryLog = vi.spyOn(database.logger, 'logQuery');
    try {
      const [listed] = await app.get(UserRepository).list('superadmin', { page: 1, limit: 10 });
      expect(listed).toHaveLength(2);
      const select = queryLog.mock.calls.find(([sql]) => sql.startsWith('SELECT'))?.[0];
      expect(select).toBeDefined();
      expect(select).not.toContain('password_hash');
      expect(select).not.toContain('"salt"');
    } finally {
      queryLog.mockRestore();
    }
    const regularAdmin = request.agent(app.getHttpServer());
    await regularAdmin.post('/api/auth/login/admin').send({ email, password: 'Password123' }).expect(200);
    await regularAdmin.put(`/api/user/${target.public_id}/verify`).expect(403);
    await regularAdmin.get('/api/user/email').query({ email: testAuthConfig.superadmin.email }).expect(404);
    await regularAdmin.get('/api/user/email').query({ email: 'unknown@example.com' }).expect(404);
    await regularAdmin.get('/api/user/email').query({ email }).expect(200)
      .expect(({ body }) => expect(body.id).toBe(target.public_id));
    await admin.get('/api/user/email').query({ email: testAuthConfig.superadmin.email }).expect(200)
      .expect(({ body }) => expect(body.id).toBe(configured.public_id));
    await regularAdmin.get('/api/user/list/1/10').expect(200).expect(({ body }) => {
      expect(body.total).toBe(1);
      expect(body.users).toEqual([expect.objectContaining({ id: target.public_id })]);
      expect(body.users[0]).not.toHaveProperty('role');
    });
    await regularAdmin.get('/api/user/role/superadmin/1/10').expect(200)
      .expect({ users: [], page: 1, limit: 10, total: 0, totalPages: 0 });
    await regularAdmin.get('/api/user/unverified/1/10').expect(200)
      .expect({ users: [], page: 1, limit: 10, total: 0, totalPages: 0 });
    await regularAdmin.get('/api/user/verified/1/10').expect(200).expect(({ body }) => {
      expect(body.total).toBe(1);
      expect(body.users[0].id).toBe(target.public_id);
    });
    await admin.get('/api/user/list/1/1').expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
      expect(body.users.map((user: { id: string }) => user.id)).toEqual([configured.public_id]);
    });
    await admin.get('/api/user/list/2/1').expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ page: 2, limit: 1, total: 2, totalPages: 2 });
      expect(body.users.map((user: { id: string }) => user.id)).toEqual([target.public_id]);
    });
    await admin.get('/api/user/list/3/1').expect(200)
      .expect({ users: [], page: 3, limit: 1, total: 2, totalPages: 2 });
    await regularAdmin.get('/api/user/list/2/1').expect(200)
      .expect({ users: [], page: 2, limit: 1, total: 1, totalPages: 1 });
    await admin.get('/api/user/email').query({ email: email.toUpperCase() }).expect(200)
      .expect(({ body }) => expect(body.id).toBe(target.public_id));
    const report = await database.getRepository(ReportEntity).save({
      user_id: target.id, name: 'Existing report', geometry: {}, results: {}, area_km2: 1,
    });
    await admin.delete(`/api/user/${target.public_id}`).expect(200);
    expect(await database.getRepository(ReportEntity).findOneByOrFail({ id: report.id })).toMatchObject({ user_id: null });
    await admin.get('/api/user/email').query({ email }).expect(404);
  });

  it('updates profile and password with session revocation and account limiter calls', async () => {
    const agent = request.agent(app.getHttpServer());
    const email = 'self-service@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'Self Service', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const user = await database.getRepository(UserEntity).findOneByOrFail({ email });
    await database.getRepository(UserEntity).update(user.id, { email_verified: true });
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    await agent.put('/api/user/update-profile').send({ username: '  Self Service  ' }).expect(400);
    expect(actions.recordProfileUpdateSuccess).not.toHaveBeenCalled();
    await agent.put('/api/user/update-profile').send({ username: 'Updated Name' }).expect(200);
    expect(actions.recordProfileUpdateSuccess).toHaveBeenCalledWith(user.public_id);
    await agent.put('/api/user/update-password').send({
      currentPassword: 'incorrect', newPassword: 'NewPassword123', confirmPassword: 'NewPassword123',
    }).expect(401);
    expect(actions.recordPasswordFailure).toHaveBeenCalledWith(user.public_id);
    await agent.put('/api/user/update-password').send({
      currentPassword: 'Password123', newPassword: 'NewPassword123', confirmPassword: 'NewPassword123',
    }).expect(200);
    expect(actions.recordPasswordSuccess).toHaveBeenCalledWith(user.public_id);
    expect(await database.getRepository(SessionEntity).countBy({ user_id: user.id })).toBe(0);
    await agent.get('/api/user/me').expect(401);
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(401);
    await agent.post('/api/auth/login').send({ email, password: 'NewPassword123' }).expect(201);
  });

  it.each(['admin', 'superadmin'] as const)('updates an authenticated %s account using its admin session', async (roleName) => {
    const agent = request.agent(app.getHttpServer());
    const email = `admin-self-service-${roleName}@example.com`;
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'Admin Self Service', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    const users = database.getRepository(UserEntity);
    const user = await users.findOneByOrFail({ email });
    const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: roleName });
    await users.update(user.id, { email_verified: true, role_id: role.role_id });
    await agent.post('/api/auth/login/admin').send({ email, password: 'Password123' }).expect(200);
    await agent.put('/api/user/update-profile').send({ username: 'Wrong Session' }).expect(401);
    await agent.put('/api/user/update-profile/admin').send({ username: 'x' }).expect(400);
    await agent.put('/api/user/update-profile/admin').send({ username: ' Updated Admin ' }).expect(200);
    await agent.get('/api/user/me/admin').expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ id: user.public_id, username: 'Updated Admin', email, role: roleName }));
    await agent.put('/api/user/update-password/admin').send({
      currentPassword: 'Password123', newPassword: 'NewPassword123', confirmPassword: 'Mismatch123',
    }).expect(400);
    await agent.put('/api/user/update-password/admin').send({
      currentPassword: 'incorrect', newPassword: 'NewPassword123', confirmPassword: 'NewPassword123',
    }).expect(401);
    await agent.get('/api/user/me/admin').expect(200);
    await agent.post('/api/auth/login').send({ email, password: 'Password123' }).expect(201);
    expect(await database.getRepository(SessionEntity).countBy({ user_id: user.id })).toBe(2);
    const changed = await agent.put('/api/user/update-password/admin').send({
      currentPassword: 'Password123', newPassword: 'NewPassword123', confirmPassword: 'NewPassword123',
    }).expect(200);
    expect(changed.headers['set-cookie']).toEqual(expect.arrayContaining([
      expect.stringMatching(/^damage_assessment_session_admin=;/),
      expect.stringMatching(/^damage_assessment_session=;/),
    ]));
    expect(await database.getRepository(SessionEntity).countBy({ user_id: user.id })).toBe(0);
    await agent.get('/api/user/me/admin').expect(401);
    await agent.get('/api/user/me').expect(401);
    await agent.post('/api/auth/login/admin').send({ email, password: 'Password123' }).expect(401);
    await agent.post('/api/auth/login/admin').send({ email, password: 'NewPassword123' }).expect(200);
  });

  it('requires an admin session for admin account updates', async () => {
    const profile = '/api/user/update-profile/admin';
    const password = '/api/user/update-password/admin';
    await request(app.getHttpServer()).put(profile).send({ username: 'Unauthorized' }).expect(401);
    await request(app.getHttpServer()).put(password).send({
      currentPassword: 'Password123', newPassword: 'NewPassword123', confirmPassword: 'NewPassword123',
    }).expect(401);
    const agent = request.agent(app.getHttpServer());
    const email = 'regular-admin-self-service@example.com';
    await request(app.getHttpServer()).post('/api/auth/register').send({
      username: 'Regular Account', email, password: 'Password123', confirmPassword: 'Password123',
    }).expect(201);
    await database.getRepository(UserEntity).update({ email }, { email_verified: true });
    await agent.post('/api/auth/login').send({
      email, password: 'Password123',
    }).expect(201);
    await agent.put(profile).send({ username: 'Unauthorized' }).expect(401);
    await agent.put(password).send({
      currentPassword: 'Password123', newPassword: 'NextPassword123', confirmPassword: 'NextPassword123',
    }).expect(401);
  });

  it('atomically deletes multiple users while preserving their reports', async () => {
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login/admin').send({
      email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
    }).expect(200);
    const emails = ['bulk-one@example.com', 'bulk-two@example.com'];
    for (const email of emails) {
      await request(app.getHttpServer()).post('/api/auth/register').send({
        username: 'Bulk User', email, password: 'Password123', confirmPassword: 'Password123',
      }).expect(201);
    }
    const users = await database.getRepository(UserEntity).findBy({ email: In(emails) });
    expect(users).toHaveLength(2);
    const configured = await database.getRepository(UserEntity).findOneByOrFail({ email: testAuthConfig.superadmin.email });
    const reports = await database.getRepository(ReportEntity).save(users.map(user => ({
      user_id: user.id, name: 'Existing report', geometry: {}, results: {}, area_km2: 1,
    })));
    await database.getRepository(UserEntity).update(users[0].id, { email_verified: true });
    const userAgent = request.agent(app.getHttpServer());
    await userAgent.post('/api/auth/login').send({ email: users[0].email, password: 'Password123' }).expect(201);
    const ids = users.map(user => user.public_id);
    const adminRole = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'admin' });
    await database.getRepository(UserEntity).update(users[1].id, { role_id: adminRole.role_id, email_verified: true });
    const regularAdmin = request.agent(app.getHttpServer());
    await regularAdmin.post('/api/auth/login/admin').send({ email: users[1].email, password: 'Password123' }).expect(200);
    await userAgent.delete('/api/user/many').send({ ids }).expect(401);
    await regularAdmin.delete('/api/user/many').send({ ids }).expect(403);
    await admin.delete('/api/user/many').send({ ids: [] }).expect(400);
    await admin.delete('/api/user/many').send({ ids: [ids[0], ids[0]] }).expect(400);
    await admin.delete('/api/user/many').send({ ids: [...ids, randomUUID()] }).expect(404);
    await admin.delete('/api/user/many').send({ ids: [...ids, configured.public_id] }).expect(403);
    expect(await database.getRepository(UserEntity).countBy({ public_id: In(ids) })).toBe(2);
    expect(await database.getRepository(ReportEntity).findBy({ id: In(reports.map(report => report.id)) }))
      .toEqual(expect.arrayContaining(users.map(user => expect.objectContaining({ user_id: user.id }))));
    await admin.delete('/api/user/many').send({ ids }).expect(200);
    expect(await database.getRepository(UserEntity).countBy({ public_id: In(ids) })).toBe(0);
    expect(await database.getRepository(ReportEntity).findBy({ id: In(reports.map(report => report.id)) }))
      .toEqual(expect.arrayContaining(reports.map(report => expect.objectContaining({ id: report.id, user_id: null }))));
    expect(await database.getRepository(SessionEntity).countBy({ user_id: In(users.map(user => user.id)) })).toBe(0);
    expect(await database.getRepository(EmailVerificationTokenEntity).countBy({ user_id: In(users.map(user => user.id)) })).toBe(0);
    await userAgent.get('/api/user/me').expect(401);
  });

  it('accepts batches larger than 100 users', async () => {
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login/admin').send({
      email: testAuthConfig.superadmin.email, password: testAuthConfig.superadmin.password,
    }).expect(200);
    const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'user' });
    const ids = Array.from({ length: 101 }, () => randomUUID());
    await database.getRepository(UserEntity).insert(ids.map(id => ({
      public_id: id, username: 'Bulk User', email: `${id}@example.com`,
      salt: 'a'.repeat(32), password_hash: 'test-hash', role_id: role.role_id, email_verified: true,
    })));
    await admin.delete('/api/user/many').send({ ids }).expect(200);
    expect(await database.getRepository(UserEntity).countBy({ public_id: In(ids) })).toBe(0);
  });
});
