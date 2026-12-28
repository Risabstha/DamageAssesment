import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, Repository } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { SessionEntity } from '../database/entities/session.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import type { PasswordData } from './password.service.js';
import { RedisStore } from '../config/redis.store.js';

export class CredentialsChangedError extends Error {
  constructor() {
    super('Account credentials changed.');
    this.name = 'CredentialsChangedError';
  }
}

export type NewUser = Pick<UserEntity, 'username' | 'email' | 'salt' | 'password_hash'>;
export type NewSession = Pick<SessionEntity, 'token_hash' | 'expires_at'>;
type SessionUser = Pick<UserEntity, 'id' | 'public_id' | 'username' | 'email' | 'role_id'> & {
  role: { name: RoleName };
};

//? TTL for cached authentication sessions in seconds - Session token and user info in cache 
const AUTH_SESSION_CACHE_TTL_SECONDS = 900;      //* 15 minutes in seconds

@Injectable()
export class AuthRepository {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(SessionEntity) private readonly sessions: Repository<SessionEntity>,
    private readonly dataSource: DataSource,
    private readonly cache: RedisStore,
  ) {}

  findUserByEmail(email: string) {
    return this.users.findOneBy({ email });         //* finds and return all attributes
  }

  async ensureSuperadmin(userData: NewUser): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const role = await manager.getRepository(RoleEntity).findOneByOrFail({ name: 'superadmin' });
      const users = manager.getRepository(UserEntity);
      await users.createQueryBuilder().insert()
        .values({ ...userData, role_id: role.role_id, email_verified: true })
        .orIgnore()
        .execute();
      const user = await users.findOne({
        where: { email: userData.email }, relations: { role: true },
      });
      if (!user || user.role.name !== 'superadmin') {
        throw new Error('Configured superadmin email conflicts with an existing non-superadmin account.');
      }
    });
  }

  async createSession(userId: number, sessionData: NewSession, expectedPasswordHash: string, adminOnly = false): Promise<RoleName | undefined> {
    return this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({
        where: { id: userId }, lock: { mode: 'pessimistic_write' },
      });
      if (!user || !user.email_verified || user.password_hash !== expectedPasswordHash) throw new CredentialsChangedError();
      let roleName: RoleName | undefined;
      if (adminOnly) {
        const role = await manager.getRepository(RoleEntity).findOneByOrFail({ role_id: user.role_id });
        if (role.name !== 'admin' && role.name !== 'superadmin')
          throw new ForbiddenException('Admin access required.');       //* status 403
        roleName = role.name;
      }
      await this.insertSession({ ...sessionData, user_id: userId }, manager);
      return roleName;
    });
  }

  async resetPassword(userId: number, expectedPasswordHash: string, password: PasswordData): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const users = manager.getRepository(UserEntity);
      const user = await users.findOne({
        where: { id: userId }, lock: { mode: 'pessimistic_write' },
      });
      if (!user || user.password_hash !== expectedPasswordHash) throw new CredentialsChangedError();
      await users.update(userId, password);
      await manager.getRepository(SessionEntity).delete({ user_id: userId });
    });
    await this.cache.invalidateAuthSessionsForUser(userId);
  }

  private async insertSession(
    session: NewSession & Pick<SessionEntity, 'user_id'>,
    manager: EntityManager,
  ): Promise<void> {
    const sessions = manager.getRepository(SessionEntity);
    await sessions.insert(session);
  }

  //? This method validates a session and retrieves the user’s profile, using Redis where possible.
  async findSessionUser(tokenHash: string): Promise<SessionUser | null> {
    const cached = await this.cache.getAuthSession(tokenHash);        //* Attempt to retrieve the session from Redis cache first
    if (cached) {
      return {
        id: cached.user_id,
        public_id: cached.public_id,
        username: cached.username,
        email: cached.email,
        role_id: cached.role_id,
        role: { name: cached.role },
      };
    }

    //* If session is not found in Redis, query the database for session and user information
    const identity = await this.sessions.createQueryBuilder('session')
      .innerJoin(UserEntity, 'user', 'user.id = session.user_id')
      .innerJoin(RoleEntity, 'role', 'role.role_id = user.role_id')
      .select('user.id', 'id')
      .addSelect('user.public_id', 'public_id')
      .addSelect('user.username', 'username')
      .addSelect('user.email', 'email')
      .addSelect('user.role_id', 'role_id')
      .addSelect('role.name', 'role')       //* role is just the alias given to role.name  
      .addSelect('session.expires_at', 'expires_at')
      .where('session.token_hash = :tokenHash', { tokenHash })
      .andWhere('session.expires_at > :now', { now: new Date() })
      .andWhere('user.email_verified = true')
      .getRawOne<{        //* getRawOne() executes the query and returns its first result as a plain object, or undefined if no row matches.
        id: number;
        public_id: string;
        username: string;
        email: string;
        role_id: number;
        role: RoleName;
        expires_at: Date | string;
      }>();
    if (!identity) return null;

    const sessionUser: SessionUser = {
      id: identity.id, public_id: identity.public_id,
      username: identity.username, email: identity.email,
      role_id: identity.role_id, role: { name: identity.role },
    };
    const expiresAt = identity.expires_at instanceof Date
      ? identity.expires_at.getTime()
      : Date.parse(identity.expires_at);
    const remainingTtl = Math.min(
      AUTH_SESSION_CACHE_TTL_SECONDS,
      Math.floor((expiresAt - Date.now()) / 1000),
    );
    if (remainingTtl > 0) {
      await this.cache.setAuthSession(tokenHash, {
        user_id: sessionUser.id,
        public_id: sessionUser.public_id,
        username: sessionUser.username,
        email: sessionUser.email,
        role_id: sessionUser.role_id,
        role: sessionUser.role.name,
      }, remainingTtl);
    }
    return sessionUser;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.sessions.delete({ token_hash: tokenHash });
    await this.cache.deleteAuthSession(tokenHash);
  }

  async deleteExpiredSessions(before: Date): Promise<void> {
    await this.sessions.delete({ expires_at: LessThanOrEqual(before) });
  }
}