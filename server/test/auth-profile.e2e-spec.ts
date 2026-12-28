import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { AuthRepository } from '../src/auth/auth.repository.js';
import { PasswordService } from '../src/auth/password.service.js';
import { UserRepository } from '../src/user/user.repository.js';
import { UserService } from '../src/user/user.service.js';
import { UserEntity } from '../src/database/entities/user.entity.js';
import { SessionEntity } from '../src/database/entities/session.entity.js';
import { RoleEntity } from '../src/database/entities/role.entity.js';
import { RedisStore } from '../src/config/redis.store.js';
import type { AuthSessionCacheEntry } from '../src/config/redis.store.js';
import { AUTH_CONFIG } from '../src/config/auth.config.js';
import { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';
import { createTestDatabase, closeTestDatabase, testAuthConfig } from './postgres.js';

describe('authentication profile persistence', () => {
  let database: DataSource;
  let module: TestingModule;
  let user: UserEntity;
  let tokenHash: string;
  const sessions = new Map<string, AuthSessionCacheEntry>();
  const cache = {
    getAuthSession: vi.fn(async (hash: string) => sessions.get(hash) ?? null),
    setAuthSession: vi.fn(async (hash: string, session: AuthSessionCacheEntry) => {
      sessions.set(hash, session);
    }),
    invalidateAuthSessionsForUser: vi.fn(async (userId: number) => {
      for (const [hash, session] of sessions) {
        if (session.user_id === userId) sessions.delete(hash);
      }
    }),
  };

  beforeAll(async () => {
    database = await createTestDatabase([]);
    await database.synchronize();
    module = await Test.createTestingModule({
      providers: [
        AuthRepository, UserRepository, UserService,
        { provide: getRepositoryToken(UserEntity), useValue: database.getRepository(UserEntity) },
        { provide: getRepositoryToken(SessionEntity), useValue: database.getRepository(SessionEntity) },
        { provide: DataSource, useValue: database },
        { provide: RedisStore, useValue: cache },
        { provide: PasswordService, useValue: {} },
        { provide: AUTH_CONFIG, useValue: testAuthConfig },
        { provide: RateLimitService, useValue: { userAccountActionRateLimiter: {
          isProfileUpdateLocked: async () => ({ locked: false }),
          recordProfileUpdateSuccess: async () => ({ locked: false }),
        } } },
      ],
    }).compile();
    await database.getRepository(RoleEntity).save([{ name: 'user' }, { name: 'admin' }]);
  });

  beforeEach(async () => {
    const role = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'user' });
    user = await database.getRepository(UserEntity).save({
      username: 'Cache User', email: `${randomUUID()}@example.com`,
      salt: 'test', password_hash: 'test', email_verified: true, role_id: role.role_id,
    });
    tokenHash = randomUUID();
    await database.getRepository(SessionEntity).save({
      token_hash: tokenHash, user_id: user.id, expires_at: new Date(Date.now() + 60_000),
    });
  });

  afterAll(async () => {
    if (module) await module.close();
    if (database) await closeTestDatabase(database);
  });

  it('loads the session and profile in one query and reloads after a profile update', async () => {
    const repository = module.get(AuthRepository);
    const log = vi.spyOn(database.logger, 'logQuery');
    try {
      expect(await repository.findSessionUser(tokenHash)).toMatchObject({ username: 'Cache User', email: user.email });
      expect(log.mock.calls.filter(([sql]) => sql.startsWith('SELECT'))).toHaveLength(1);
      log.mockClear();
      expect(await repository.findSessionUser(tokenHash)).toMatchObject({ username: 'Cache User' });
      expect(log.mock.calls.filter(([sql]) => sql.startsWith('SELECT'))).toHaveLength(0);
    } finally {
      log.mockRestore();
    }
    await module.get(UserService).updateProfile(user.public_id, { username: 'Cache Updated' });
    expect(cache.invalidateAuthSessionsForUser).toHaveBeenCalledWith(user.id);
    expect(await repository.findSessionUser(tokenHash)).toMatchObject({ username: 'Cache Updated' });
  });

  it('checks role and session expiry again after session invalidation', async () => {
    const repository = module.get(AuthRepository);
    await repository.findSessionUser(tokenHash);
    const admin = await database.getRepository(RoleEntity).findOneByOrFail({ name: 'admin' });
    await database.getRepository(UserEntity).update(user.id, { role_id: admin.role_id });
    await cache.invalidateAuthSessionsForUser(user.id);
    expect(await repository.findSessionUser(tokenHash)).toMatchObject({ role: { name: 'admin' } });
    await database.getRepository(SessionEntity).update({ user_id: user.id }, { expires_at: new Date(0) });
    await cache.invalidateAuthSessionsForUser(user.id);
    expect(await repository.findSessionUser(tokenHash)).toBeNull();
  });

});
