import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import { ReportEntity } from '../database/entities/report.entity.js';
import { EmailVerificationTokenEntity } from '../database/entities/email-verification-token.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';
import { AUTH_CONFIG } from '../config/auth.config.js';
import type { AuthConfig } from '../config/auth.config.js';
import { normalizeEmail } from '../auth/auth.validation.js';
import type { AdminUserUpdate } from './user.pipes.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';

export type ListedUser = Pick<UserEntity, 'public_id' | 'username' | 'email' | 'email_verified' | 'created_at' | 'updated_at'> & {
  role: Pick<RoleEntity, 'name'>;
};

@Injectable()
export class UserRepository {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,             //* represents the UserEntity   |||  table name : 'users' - @Entity('users')
    private readonly dataSource: DataSource,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  //? Gets the List accourding to user roles and filters (role, verified) with pagination
  async list(myRole: RoleName, { page, limit }: PaginationInput, searchedRole?: RoleName, verified?: boolean): Promise<[ListedUser[], number]> {
    
    //!  createQueryBuilder('user') = starts a query on users, with alias user. |||   createQueryBuilder() gives you more control over how you construct your database queries.
    const query = this.users.createQueryBuilder('user')        //* 'user' is an alias for the user entity/table in this query
      //!  join the user’s role, and call the joined result role
      .innerJoinAndSelect('user.role', 'role')                 //*  joins each user’s role.    ||| 'user.role' refers to the role relationship defined on UserEntity.
                                                               //* 'role' is the alias used to refer to the joined role table, such as role.name
      .select(['user.id', 'user.public_id', 'user.username', 'user.email', 'user.email_verified', 'role.name', 'user.created_at', 'user.updated_at'])  //*  chooses the fields to fetch.
      .orderBy('user.id', 'ASC')                               //*  orders users by their ID in ascending order.
      .skip((page - 1) * limit)                                //*  skips users from previous pages.
      .take(limit);                                            //*  returns at most limit users.

    if (myRole !== 'superadmin') {
      query.andWhere('role.name != :excludedRole', { excludedRole: 'superadmin' });       //* adds where condition to exclude superadmin roles
    }
    if (searchedRole !== undefined) {
      query.andWhere('role.name = :searchedRole', { searchedRole });                       //* adds where condition to filter by searched role
    }
    if (verified !== undefined) {
      query.andWhere('user.email_verified = :verified', { verified });                     //* adds where condition to filter by email verification status
    }
    return query.getManyAndCount();
  }

  async findByEmail(email: string, myRole: RoleName) {
    const user = await this.users.findOne({
      where: { 
        email,
        ...(myRole !== 'superadmin' ? { role: { name: Not('superadmin') } } : {}),
      },
      select: { id: true, public_id: true, username: true, email: true, email_verified: true, role: true, created_at: true, updated_at: true },
      relations: { role: true },
    });
    // if (!user) throw new NotFoundException('User not found.');            //! Throws an exception if the user is not found instead of null
    return user;        //* (if no user is found, it will return null instead of throwing an exception)
  }

  /*
  ? withLockedUser runs an operation on a user inside a database transaction:
      * Finds the user by public ID and locks their row, making competing updates wait.
      * Throws 404 if the user doesn’t exist.
      * Runs action with the user and transaction manager.
      * Commits if the action succeeds; rolls back if it throws. The lock is then released.
  */
  async withLockedUser<T>(
    publicId: string,
    action: (user: UserEntity, manager: EntityManager) => Promise<T>,         //* An asynchronous callback that receives the user and transaction manager, and returns a value of type T.
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {                   //* Starts a database transaction and provides its manager (typeORM EntityManager)
      const user = await manager.getRepository(UserEntity).findOne({          //* Uses the transaction manager to find one user.
        where: { public_id: publicId },
        lock: { mode: 'pessimistic_write' },                                  //* Locks the row for writing until the transaction ends. Competing writes to that row must wait
      });
      if (!user) throw new NotFoundException('User not found.');
      return action(user, manager);                                           //* Runs the supplied callback with the locked user and manager. The transaction waits for the callback’s promise: it commits on success or rolls back on failure.
    });
  }

  async update(publicId: string, input: AdminUserUpdate): Promise<number> {
    return this.withLockedUser(publicId, async (user, manager) => {
      if (input.role !== undefined && input.role !== 'superadmin')
        this.protectBootstrap(user);
      const changes: { username?: string; role_id?: number } = {};
      if (input.username !== undefined) changes.username = input.username;
      if (input.role !== undefined) {
        const role = await manager
          .getRepository(RoleEntity)
          .findOneByOrFail({ name: input.role });       //* finds the role entities id by name 
        changes.role_id = role.role_id;
      }
      await manager.getRepository(UserEntity).update(user.id, changes);
      return user.id;
    });
  }

  async verify(publicId: string): Promise<number> {
    return this.withLockedUser(publicId, async (user, manager) => {
      await manager
        .getRepository(UserEntity)
        .update(user.id, { email_verified: true });
      await manager.getRepository(EmailVerificationTokenEntity).delete({ user_id: user.id });
      return user.id;
    });
  }

  async deleteMany(publicIds: string[]): Promise<number[]> {
    return this.dataSource.transaction(async manager => {
      const users = await manager.getRepository(UserEntity).createQueryBuilder('user')      //* users table alias is 'user'
       //! :publicIds is a query parameter supplied by { publicIds }.   
       //   * PostgreSQL’s ANY checks whether a comparison is true for at least one value in an array.
       //   * :publicIds is a query parameter supplied by { publicIds }.
       //   * CAST(... AS uuid[]) tells PostgreSQL to treat it as an array of UUIDs.
       //   * = ANY(...) matches the user’s ID against each value in that array.

        .where('user.public_id = ANY(CAST(:publicIds AS uuid[]))', { publicIds })
        .orderBy('user.id', 'ASC')
        .setLock('pessimistic_write')
        .getMany();
      if (users.length !== publicIds.length) throw new NotFoundException('User not found.');
      for (const user of users) this.protectBootstrap(user);
      const ids = users.map(user => user.id);
      await manager.createQueryBuilder().update(ReportEntity)
        .set({ user_id: null })
        .where('user_id = ANY(CAST(:ids AS integer[]))', { ids })
        .execute();
      await manager.createQueryBuilder().delete().from(UserEntity)
        .where('id = ANY(CAST(:ids AS integer[]))', { ids })
        .execute();
      return ids;
    });
  }

  private protectBootstrap(user: UserEntity): void {
    if (user.email === normalizeEmail(this.config.superadmin.email))
      throw new ForbiddenException(
        'The configured superadmin cannot be deleted or demoted.',
      );
  }
}
