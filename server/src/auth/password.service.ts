import { Inject, Injectable } from '@nestjs/common';
import { createHmac, randomBytes } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';
import { AUTH_CONFIG } from '../config/auth.config.js';
import type { AuthConfig } from '../config/auth.config.js';
import type { UserEntity } from '../database/entities/user.entity.js';

export type PasswordData = Pick<UserEntity, 'salt' | 'password_hash'>;

@Injectable()
export class PasswordService {
  constructor(@Inject(AUTH_CONFIG) private readonly config: AuthConfig) {}

  async createHash(password: string): Promise<PasswordData> {
    const salt = randomBytes(16).toString('hex');
    const password_hash = await hash(this.peppered(password), {
      type: argon2id,
      salt: Buffer.from(salt, 'hex'),
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
      hashLength: 32,
    });
    return { salt, password_hash };
  }

  async matches(password: string, stored: PasswordData): Promise<boolean> {
    if (!stored.password_hash.startsWith('$argon2id$')) return false;
    return verify(stored.password_hash, this.peppered(password));
  }

  private peppered(password: string): Buffer {
    return createHmac('sha256', this.config.pepper).update(password).digest();
  }
}
