import {
  BadRequestException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PasswordService } from '../auth/password.service.js';
import { RateLimitService } from '../common/middleware/rateLimit.middleware.js';
import type { LockStatus } from '../common/middleware/rateLimit.middleware.js';
import { SessionEntity } from '../database/entities/session.entity.js';
import { UserEntity } from '../database/entities/user.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import { UserRepository } from './user.repository.js';
import type { ListedUser } from './user.repository.js';
import type { AdminUserUpdate, PasswordUpdate } from './user.pipes.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { RedisStore } from '../config/redis.store.js';

/*
  ? QueryBuilder in TypeORM allows you to construct SQL queries programmatically with fine-grained control. When the query is complex, involving multiple conditions, joins, or custom selections, QueryBuilder is preferred over simple repository methods. 
 ! createQueryBuilder() gives you more control over the SQL query. It’s useful for complex conditions, joins, custom selections, and PostgreSQL-specific operations such as ANY(...).
   QueryBuilder lets you control:
    * Conditions: combine .where(), .andWhere(), and .orWhere().
    * Joins: include data from related tables.
    * Selected fields: choose which columns to return.
    * Sorting and pagination: use .orderBy(), .skip(), and .take().
    * Database-specific SQL: use expressions such as PostgreSQL’s ANY(...).
 */

@Injectable()
export class UserService {
  constructor(
    private readonly repository: UserRepository,
    private readonly passwords: PasswordService,
    private readonly rates: RateLimitService,
    private readonly cache: RedisStore,
  ) {}

  //? runs withLockedUser ==> inside withLockedUser (db transaction :- find and locks the user row for update) ==> inside withLockedUser callback function is executed with the locked user and transaction manager.
  async updateProfile(
    publicId: string,
    input: { username: string },
  ): Promise<void> {
    const userId = await this.repository.withLockedUser(publicId, async (user, manager) => {
      //* Finds and locks the user in a database transaction, then runs this callback. The callback receives the locked user and the transaction’s manager
      const limiter = this.rates.userAccountActionRateLimiter; //* Gets the account-action rate limiter.
      this.requireUnlocked(await limiter.isProfileUpdateLocked(publicId)); //* Checks whether profile updates are currently locked for this user.
      if (user.username === input.username)
        throw new BadRequestException(
          'New username cannot be the same as the current username.',
        );
      await manager.getRepository(UserEntity).update(user.id, input); //* Updates the user’s database row using its internal ID (id -PK column).
      await limiter.recordProfileUpdateSuccess(publicId); //* Records the successful update in Redis for rate limiting.
      return user.id;
    });
    await this.cache.invalidateAuthSessionsForUser(userId);
  }

  async updatePassword(publicId: string, input: PasswordUpdate): Promise<void> {
    const userId = await this.repository.withLockedUser(publicId, async (user, manager) => {
      const limiter = this.rates.userAccountActionRateLimiter;
      this.requireUnlocked(await limiter.isPasswordFailureLocked(publicId));
      this.requireUnlocked(await limiter.isPasswordSuccessLocked(publicId));
      if (!(await this.passwords.matches(input.currentPassword, user))) {
        const failure = await limiter.recordPasswordFailure(publicId);
        this.requireUnlocked(failure);
        throw new UnauthorizedException({
          statusCode: 401,
          message: 'Current password is incorrect.',
          remainingAttempts: failure.remainingAttempts,
        });
      }
      if (await this.passwords.matches(input.newPassword, user))
        throw new BadRequestException(
          'New password cannot be the same as the current password.',
        );
      const password = await this.passwords.createHash(input.newPassword);
      await manager.getRepository(UserEntity).update(user.id, password);
      await manager.getRepository(SessionEntity).delete({ user_id: user.id });
      await limiter.recordPasswordSuccess(publicId);
      await limiter.clearPasswordFailures(publicId);
      return user.id;
    });
    await this.cache.invalidateAuthSessionsForUser(userId);
  }

  async list(
    my_role: RoleName,
    pagination: PaginationInput,
    searched_role?: RoleName,
    verified?: boolean,
  ) {
    const [users, total] = await this.repository.list(
      my_role,
      pagination,
      searched_role,
      verified,
    ); //* list is custom method, for fetching users with optional role and verification filters
    const visibleUsers =
      my_role === 'superadmin'
        ? users.map((user) => this.publicUser_superadmin(user))
        : users.map((user) => this.publicUser(user));
    return {
      users: visibleUsers,
      ...pagination,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    };
  }

  async byEmail(email: string, myRole: RoleName) {
    const user = await this.repository.findByEmail(email, myRole);

    if (!user) return null;

    return this.publicUser(user);
  }

  async update(publicId: string, input: AdminUserUpdate): Promise<void> {
    const userId = await this.repository.update(publicId, input);
    await this.cache.invalidateAuthSessionsForUser(userId);
  }

  async verify(publicId: string): Promise<void> {
    const userId = await this.repository.verify(publicId);
    await this.cache.invalidateAuthSessionsForUser(userId);
  }
  async deleteMany(publicIds: string[]): Promise<void> {
    const userIds = await this.repository.deleteMany(publicIds);
    await Promise.all(userIds.map((userId) => this.cache.invalidateAuthSessionsForUser(userId)));
  }

  private publicUser(
    user: Pick<
      ListedUser,
      'public_id' | 'username' | 'email' | 'email_verified' | 'role' | 'created_at' | 'updated_at'
    >,
  ) {
    return {
      id: user.public_id,
      username: user.username,
      email: user.email,
      email_verified: user.email_verified,
      role: user.role.name,
      created_at: this.createdAt(user),     //* function that takes created_at from user
      updated_at: this.updatedAt(user),
    };
  }
  private publicUser_superadmin(user: ListedUser) {
    return {
      id: user.public_id,
      username: user.username,
      email: user.email,
      email_verified: user.email_verified,
      role: user.role.name,
      created_at: this.createdAt(user),
      updated_at: this.updatedAt(user),
    };
  }

  private requireUnlocked(status: LockStatus): void {
    if (status.locked)
      throw new HttpException(
        {
          statusCode: 429,
          message: 'Too many account updates or attempts.',
          retryAfterSeconds: status.retryAfterSeconds,
        },
        429,
      );
  }

    private createdAt(report: Pick<UserEntity, 'created_at'>) {
      return report.created_at.toISOString().slice(0, 19).replace('T', ' ');
    }
    private updatedAt(report: Pick<UserEntity, 'updated_at'>) {
      return report.updated_at.toISOString().slice(0, 19).replace('T', ' ');
    }

}
