import { Injectable } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import { EmailVerificationTokenEntity } from '../database/entities/email-verification-token.entity.js';
import type { NewUser } from './auth.repository.js';

type NewToken = { token_hash: string; expires_at: Date };
type VerificationResult = 'success' | 'invalid' | 'expired';

@Injectable()
export class EmailVerificationRepository {
  constructor(private readonly dataSource: DataSource) {}

  findUser(email: string): Promise<UserEntity | null> {
    return this.dataSource.getRepository(UserEntity).findOneBy({ email });
  }

  //? Register a new user along with an email verification token (unverified)
  async createUser(userData: NewUser, token: NewToken): Promise<UserEntity> {
    return this.dataSource.transaction(async manager => {
      const role = await manager.getRepository(RoleEntity).findOneByOrFail({ name: 'user' });
      const user = await manager.getRepository(UserEntity).save({ ...userData, role_id: role.role_id, email_verified: false });
      await manager.getRepository(EmailVerificationTokenEntity).insert({ ...token, user_id: user.id });
      return user;
    });
  }

  async replaceToken(email: string, generate: () => { record: NewToken; link: string }): Promise<{ user: UserEntity; link: string } | null> {
    return this.dataSource.transaction(async manager => {
      const user = await manager.getRepository(UserEntity).findOne({        //* Gets the repository associated with your UserEntity.
        where: { email },                       //* Finds one user whose email matches the supplied email variable. If no matching user exists, it returns null.            
        select: {                               //* the returned object contains only:
          id: true,
          email: true,  
          username: true,
          email_verified: true
        },
        lock: { mode: 'pessimistic_write' },    //* The lock ensures that the row is locked for writing, preventing concurrent modifications during the transaction.          
      }); 
      if (!user || user.email_verified) return null;
      const token = generate();
      const tokens = manager.getRepository(EmailVerificationTokenEntity);
      await tokens.update({ user_id: user.id, used_at: IsNull() }, { used_at: new Date() });
      await tokens.insert({ ...token.record, user_id: user.id });
      return { user, link: token.link };
    });
  }

  async consume(hash: string): Promise<VerificationResult> {
    return this.dataSource.transaction(async manager => {
      const tokens = manager.getRepository(EmailVerificationTokenEntity);
      const initial = await tokens.findOneBy({ token_hash: hash });
      if (!initial) return 'invalid';
      const users = manager.getRepository(UserEntity);
      const user = await users.findOne({ where: { id: initial.user_id }, lock: { mode: 'pessimistic_write' } });
      if (!user || user.email_verified) return 'invalid';
      const token = await tokens.findOneBy({ id: initial.id, user_id: user.id });
      if (!token || token.used_at) return 'invalid';
      const now = new Date();
      if (token.expires_at <= now) return 'expired';
      await users.update(user.id, { email_verified: true });
      await tokens.delete({ user_id: user.id });
      return 'success';
    });
  }
}
