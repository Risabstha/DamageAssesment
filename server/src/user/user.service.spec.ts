import { BadRequestException, HttpException, UnauthorizedException } from '@nestjs/common';
import { vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import type { UserEntity } from '../database/entities/user.entity.js';
import type { UserRepository } from './user.repository.js';
import type { PasswordService } from '../auth/password.service.js';
import type { RateLimitService } from '../common/middleware/rateLimit.middleware.js';
import { UserService } from './user.service.js';
import type { RedisStore } from '../config/redis.store.js';

describe('UserService', () => {
  const id = 'fa4bfddd-df31-4b52-aab3-bc3800952d4d';
  const user = { id: 1, public_id: id, username: 'Current', password_hash: 'hash', salt: 'salt' } as UserEntity;
  const users = { update: vi.fn().mockResolvedValue(undefined) };
  const sessions = { delete: vi.fn().mockResolvedValue(undefined) };
  const manager = { getRepository: vi.fn().mockImplementation(entity => entity.name === 'UserEntity' ? users : sessions) } as unknown as EntityManager;
  const repository = {
    withLockedUser: vi.fn(async <T>(_id: string, action: (user: UserEntity, manager: EntityManager) => Promise<T>) => action(user, manager)),
    update: vi.fn(),
    verify: vi.fn(),
    deleteMany: vi.fn(),
    list: vi.fn(), findByEmail: vi.fn(),
  };
  const passwords = { matches: vi.fn(), createHash: vi.fn().mockResolvedValue({ salt: 'new', password_hash: 'newhash' }) };
  const unlocked = { locked: false, retryAfterSeconds: 0 };
  const limiter = {
    isProfileUpdateLocked: vi.fn().mockResolvedValue(unlocked),
    recordProfileUpdateSuccess: vi.fn().mockResolvedValue(unlocked),
    isPasswordFailureLocked: vi.fn().mockResolvedValue(unlocked),
    isPasswordSuccessLocked: vi.fn().mockResolvedValue(unlocked),
    recordPasswordFailure: vi.fn().mockResolvedValue({ ...unlocked, remainingAttempts: 4 }),
    recordPasswordSuccess: vi.fn().mockResolvedValue(unlocked),
    clearPasswordFailures: vi.fn().mockResolvedValue(undefined),
  };
  const cache = {
    invalidateAuthSessionsForUser: vi.fn().mockResolvedValue(undefined),
  };
  const service = new UserService(
    repository as unknown as UserRepository,
    passwords as unknown as PasswordService,
    { userAccountActionRateLimiter: limiter } as unknown as RateLimitService,
    cache as unknown as RedisStore,
  );
  const input = { currentPassword: 'OldPass1', newPassword: 'NewPass1' };

  beforeEach(() => { vi.clearAllMocks(); });

  it('checks and records profile updates, rejecting a locked account', async () => {
    await service.updateProfile(id, { username: 'Updated' });
    expect(users.update).toHaveBeenCalledWith(1, { username: 'Updated' });
    expect(limiter.recordProfileUpdateSuccess).toHaveBeenCalledWith(id);
    expect(cache.invalidateAuthSessionsForUser).toHaveBeenCalledWith(1);
    limiter.isProfileUpdateLocked.mockResolvedValueOnce({ locked: true, retryAfterSeconds: 20 });
    await expect(service.updateProfile(id, { username: 'Updated' })).rejects.toBeInstanceOf(HttpException);
    expect(users.update).toHaveBeenCalledTimes(1);
  });

  it('rejects the current username without updating or consuming the rate limit', async () => {
    await expect(service.updateProfile(id, { username: 'Current' }))
      .rejects.toThrow('New username cannot be the same as the current username.');
    expect(users.update).not.toHaveBeenCalled();
    expect(limiter.recordProfileUpdateSuccess).not.toHaveBeenCalled();
    expect(cache.invalidateAuthSessionsForUser).not.toHaveBeenCalled();
  });

  it('surfaces session invalidation failures after a profile update', async () => {
    cache.invalidateAuthSessionsForUser.mockRejectedValueOnce(new Error('Cache unavailable'));
    await expect(service.updateProfile(id, { username: 'Updated' })).rejects.toThrow('Cache unavailable');
    expect(users.update).toHaveBeenCalledWith(1, { username: 'Updated' });
  });

  it('records incorrect passwords and rejects a locked account', async () => {
    passwords.matches.mockResolvedValueOnce(false);
    await expect(service.updatePassword(id, input)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(limiter.recordPasswordFailure).toHaveBeenCalledWith(id);
    expect(users.update).not.toHaveBeenCalled();
    limiter.isPasswordSuccessLocked.mockResolvedValueOnce({ locked: true, retryAfterSeconds: 20 });
    await expect(service.updatePassword(id, input)).rejects.toBeInstanceOf(HttpException);
    expect(passwords.matches).toHaveBeenCalledTimes(1);
  });

  it('rejects unchanged passwords and revokes sessions on a successful change', async () => {
    passwords.matches.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    await expect(service.updatePassword(id, input)).rejects.toBeInstanceOf(BadRequestException);
    passwords.matches.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await service.updatePassword(id, input);
    expect(users.update).toHaveBeenCalledWith(1, { salt: 'new', password_hash: 'newhash' });
    expect(sessions.delete).toHaveBeenCalledWith({ user_id: 1 });
    expect(cache.invalidateAuthSessionsForUser).toHaveBeenCalledWith(1);
    expect(limiter.recordPasswordSuccess).toHaveBeenCalledWith(id);
    expect(limiter.clearPasswordFailures).toHaveBeenCalledWith(id);
  });

  it('invalidates cached sessions after administrative user changes', async () => {
    repository.update.mockResolvedValueOnce(2);
    repository.verify.mockResolvedValueOnce(3);
    repository.deleteMany.mockResolvedValueOnce([4, 5]);

    await service.update(id, { username: 'Renamed' });
    await service.verify(id);
    await service.deleteMany([id, 'another-id']);

    expect(cache.invalidateAuthSessionsForUser).toHaveBeenNthCalledWith(1, 2);
    expect(cache.invalidateAuthSessionsForUser).toHaveBeenNthCalledWith(2, 3);
    expect(cache.invalidateAuthSessionsForUser).toHaveBeenNthCalledWith(3, 4);
    expect(cache.invalidateAuthSessionsForUser).toHaveBeenNthCalledWith(4, 5);
  });

  it('counts only visible users and preserves role-specific fields', async () => {
    const records = [{
      id: 1, public_id: id, password_hash: 'hash', salt: 'salt',
      username: 'Name', email: 'name@example.com', email_verified: true, role: { name: 'admin' },
    }, {
      id: 2, public_id: 'other-id', username: 'Root', email: 'root@example.com',
      email_verified: true, role: { name: 'superadmin' },
    }];
    const pagination = { page: 1, limit: 10 };
    repository.list.mockResolvedValueOnce([[records[0]], 1]).mockResolvedValueOnce([records, 2]).mockResolvedValueOnce([[], 0]);
    expect(await service.list('admin', pagination, 'admin', true)).toEqual({
      users: [{ id, username: 'Name', email: 'name@example.com', email_verified: true }],
      page: 1, limit: 10, total: 1, totalPages: 1,
    });
    expect(repository.list).toHaveBeenCalledWith('admin', pagination, 'admin', true);
    expect(await service.list('superadmin', pagination)).toEqual({
      users: [
        { id, username: 'Name', email: 'name@example.com', email_verified: true, role: 'admin' },
        { id: 'other-id', username: 'Root', email: 'root@example.com', email_verified: true, role: 'superadmin' },
      ],
      page: 1, limit: 10, total: 2, totalPages: 1,
    });
    expect(await service.list('admin', pagination)).toEqual({ users: [], page: 1, limit: 10, total: 0, totalPages: 0 });
  });
});
