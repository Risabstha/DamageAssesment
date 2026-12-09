import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { QueryFailedError } from 'typeorm';
import type { Request, Response } from 'express';
import { AuthRepository, CredentialsChangedError } from './auth.repository.js';
import type { NewSession } from './auth.repository.js';
import type { UserEntity } from '../database/entities/user.entity.js';
import type { RoleName } from '../database/entities/role.entity.js';

export type AuthUser = Pick<
  UserEntity,
  'id' | 'public_id' | 'username' | 'email' | 'role_id'
> & { role: RoleName };

@Injectable()
export class SessionService {
  private readonly sameSite: 'strict' | 'lax' | 'none';

  constructor(private readonly authRepository: AuthRepository) {
    const sameSite = process.env.COOKIE_SAME_SITE ?? 'strict';
    if (sameSite !== 'strict' && sameSite !== 'lax' && sameSite !== 'none') {
      throw new Error('COOKIE_SAME_SITE must be strict, lax, or none.');
    }
    this.sameSite = sameSite;
  }

  //? Creates a new session for an existing user and sets the session cookie. 
  async createSession(userId: number, res: Response, expectedPasswordHash: string): Promise<void> {
    try {
      await this.createWithRetry(
        (session) => this.authRepository.createSession(userId, session, expectedPasswordHash),
        res,
      );
    } catch (error) {
      if (error instanceof CredentialsChangedError) {
        throw new UnauthorizedException('Credentials changed. Please sign in again.');
      }
      throw error;
    }
  }

  private async createWithRetry<T>(
    persist: (session: NewSession) => Promise<T>,
    res: Response,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const session = this.generateSession();
      try {
        const created = await persist({
          token_hash: this.hashToken(session.token),
          expires_at: session.expires,
        });
        this.setCookie(res, session);
        return created;
      } catch (error: unknown) {
        if (
          !(error instanceof QueryFailedError) ||
          !error.driverError ||
          typeof error.driverError !== 'object' ||
          !('code' in error.driverError) ||
          error.driverError.code !== '23505' ||
          !('constraint' in error.driverError) ||
          error.driverError.constraint !== 'sessions_pkey'
        ) {
          throw error;
        }
      }
    }
    throw new ServiceUnavailableException('Unable to create a unique session. Please try again.');
  }

  //? Validates the session token from the request and returns the authenticated user if valid. 
  //? Returns null if invalid or not found.
  async validate(req: Request): Promise<AuthUser | null> {
    const token = this.token(req);
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
    const user = await this.authRepository.findSessionUser(this.hashToken(token));
    if (!user) return null;
    return {
      id: user.id,                
      public_id: user.public_id,
      username: user.username,
      email: user.email,
      role_id: user.role_id,
      role: user.role.name,
    };
  }

  async revoke(req: Request, res: Response): Promise<void> {
    const token = this.token(req);
    if (token) await this.authRepository.deleteSession(this.hashToken(token));
    res.clearCookie('damage_assessment_session', { path: '/' });
  }

  private generateSession() {
    const token = randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + (Number(process.env.SESSION_EXP_DAYS) || 7) * 24 * 60 * 60 * 1000);
    return { token, expires };
  }

  private setCookie(res: Response, session: { token: string; expires: Date }) {
    res.cookie('damage_assessment_session', session.token, {
      httpOnly: true,
      sameSite: this.sameSite,
      secure: process.env.NODE_ENV === 'production',    //* cookies_secure: true in production, false otherwise
      path: '/',
      expires: session.expires,
    });
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private token(req: Request) {
    return req.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('damage_assessment_session='))
      ?.slice('damage_assessment_session='.length);
  }
}