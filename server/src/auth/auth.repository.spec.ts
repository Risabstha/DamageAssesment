import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { SessionEntity } from '../database/entities/session.entity.js';
import { RedisStore } from '../config/redis.store.js';
import { AuthRepository } from './auth.repository.js';

describe('authentication session cache', () => {
  const identity = {
    id: 1, public_id: 'fa4bfddd-df31-4b52-aab3-bc3800952d4d',
    role_id: 1, role: 'user', username: 'Name', email: 'name@example.com',
    expires_at: new Date(Date.now() + 60 * 60_000),
  };
  const profile = { username: 'Name', email: 'name@example.com' };
  const query = () => ({
    innerJoin: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(), where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(), getRawOne: vi.fn(),
  });
  const sessionQuery = query();
  const userQuery = vi.fn();
  const cache = {
    getAuthSession: vi.fn(),
    setAuthSession: vi.fn(),
  };
  let repository: AuthRepository;

  beforeEach(async () => {
    vi.clearAllMocks();
    sessionQuery.getRawOne.mockResolvedValue(identity);
    cache.getAuthSession.mockResolvedValue(null);
    cache.setAuthSession.mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      providers: [
        AuthRepository,
        { provide: getRepositoryToken(UserEntity), useValue: { createQueryBuilder: userQuery } },
        { provide: getRepositoryToken(SessionEntity), useValue: { createQueryBuilder: () => sessionQuery } },
        { provide: DataSource, useValue: {} },
        { provide: RedisStore, useValue: cache },
      ],
    }).compile();
    repository = module.get(AuthRepository);
  });

  it('loads the identity with one database query on a cache miss, then uses the session cache', async () => {
    expect(await repository.findSessionUser('hashed-token')).toMatchObject({ ...profile, role: { name: 'user' } });
    expect(sessionQuery.addSelect).toHaveBeenCalledWith('user.username', 'username');
    expect(sessionQuery.addSelect).toHaveBeenCalledWith('user.email', 'email');
    expect(cache.setAuthSession).toHaveBeenCalledWith(
      'hashed-token',
      {
        user_id: identity.id,
        public_id: identity.public_id,
        ...profile,
        role_id: identity.role_id,
        role: identity.role,
      },
      expect.any(Number),
    );
    cache.getAuthSession.mockResolvedValue({
      user_id: identity.id,
      public_id: identity.public_id,
      ...profile,
      role_id: identity.role_id,
      role: identity.role,
    });
    await repository.findSessionUser('hashed-token');
    expect(userQuery).not.toHaveBeenCalled();
    expect(sessionQuery.getRawOne).toHaveBeenCalledOnce();
    expect(sessionQuery.andWhere).toHaveBeenCalledWith('user.email_verified = true');
    expect(sessionQuery.andWhere).toHaveBeenCalledWith('session.expires_at > :now', { now: expect.any(Date) });
  });

  it('does not query PostgreSQL when a valid session is cached', async () => {
    cache.getAuthSession.mockResolvedValue({
      user_id: identity.id,
      public_id: identity.public_id,
      ...profile,
      role_id: identity.role_id,
      role: identity.role,
    });
    expect(await repository.findSessionUser('hashed-token')).toMatchObject({
      id: identity.id,
      public_id: identity.public_id,
      ...profile,
      role: { name: 'user' },
    });
    expect(sessionQuery.getRawOne).not.toHaveBeenCalled();
    expect(userQuery).not.toHaveBeenCalled();
  });

  it('does not cache expired, revoked, deleted or unverified accounts', async () => {
    sessionQuery.getRawOne.mockResolvedValue(undefined);
    expect(await repository.findSessionUser('hashed-token')).toBeNull();
    expect(cache.setAuthSession).not.toHaveBeenCalled();
    expect(userQuery).not.toHaveBeenCalled();
  });

  it('returns and caches the current profile and role on a cache miss', async () => {
    sessionQuery.getRawOne.mockResolvedValue({ ...identity, role: 'admin', role_id: 2, username: 'Updated' });
    expect(await repository.findSessionUser('hashed-token')).toMatchObject({
      username: 'Updated', role: { name: 'admin' }, role_id: 2,
    });
    expect(cache.setAuthSession).toHaveBeenCalledWith('hashed-token', expect.objectContaining({
      username: 'Updated', role: 'admin', role_id: 2,
    }), expect.any(Number));
  });
});
