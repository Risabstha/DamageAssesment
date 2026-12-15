import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { SessionEntity } from '../database/entities/session.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import type { PasswordData } from './password.service.js';

export class CredentialsChangedError extends Error {
  constructor() {
    super('Account credentials changed.');
    this.name = 'CredentialsChangedError';
  }
}

export type NewUser = Pick<UserEntity, 'username' | 'email' | 'salt' | 'password_hash'>;
export type NewSession = Pick<SessionEntity, 'token_hash' | 'expires_at'>;

@Injectable()
export class AuthRepository {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(SessionEntity) private readonly sessions: Repository<SessionEntity>,
    private readonly dataSource: DataSource,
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
  }

  private async insertSession(
    session: NewSession & Pick<SessionEntity, 'user_id'>,
    manager: EntityManager,
  ): Promise<void> {
    const sessions = manager.getRepository(SessionEntity);
    await sessions.insert(session);
  }

  async findSessionUser(tokenHash: string): Promise<UserEntity | null> {
    const session = await this.sessions.findOneBy({
      token_hash: tokenHash, expires_at: MoreThan(new Date()),
    });
    if (!session) return null;
    return this.users.findOne({ 
      where: { id: session.user_id, email_verified: true },           //* id are required cause sessiont table uses id as FK
      relations: { role: true },
      select: {
        id: true, public_id: true, username: true, email: true, role_id: true,
        role: { role_id: true, name: true },
      },
    });
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.sessions.delete({ token_hash: tokenHash });
  }

  async deleteExpiredSessions(before: Date): Promise<void> {
    await this.sessions.delete({ expires_at: LessThanOrEqual(before) });
  }
}