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

export type SessionKind = 'user' | 'admin';
export const sessionCookies: Readonly<Record<SessionKind, string>> = {
  user: 'damage_assessment_session',
  admin: 'damage_assessment_session_admin',
};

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

  /*
   ? Creates a new session for an existing user and sets the session cookie. 
      * The first two lines are TypeScript overloads: they describe the method’s two allowed forms.
      * The method attempts to create a unique session up to three times in case of conflicts.
    ! The TS overloads make the return type more precise: TypeScript knows an admin login returns a role, while a normal login returns nothing. Without them, the admin caller would need to check whether the role is present.
   */
  createSession(userId: number, res: Response, expectedPasswordHash: string): Promise<void>;
  createSession(userId: number, res: Response, expectedPasswordHash: string, adminOnly: true): Promise<RoleName>;
  async createSession(userId: number, res: Response, expectedPasswordHash: string, adminOnly = false): Promise<RoleName | void> {
    try {
      return await this.createWithRetry(            //* attempts to create a unique session and retries if necessary and sets cookies on session creation
        async (session) => {
          const role = adminOnly
            ? await this.authRepository.createSession(userId, session, expectedPasswordHash, true)      //* true indicates adminOnly=true
            : await this.authRepository.createSession(userId, session, expectedPasswordHash);
          if (adminOnly && !role) throw new Error('Admin session was created without a role.');
          return role;
        },
        res,
        adminOnly ? 'admin' : 'user',
      );
    } catch (error) {
      if (error instanceof CredentialsChangedError) {
        throw new UnauthorizedException('Credentials changed. Please sign in again.');
      }
      throw error;
    }
  }

  //? Attempts to create a unique session by calling the provided persist function,  generates a session and retries if a session token collides.
  //? Retries up to three times in case of conflicts with existing sessions.
  //? Throws a ServiceUnavailableException if unable to create a unique session.
  private async createWithRetry<T>(
    persist: (session: NewSession) => Promise<T>,
    res: Response,
    kind: SessionKind,
  ): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const session = this.generateSession();
      try {
        const created = await persist({
          token_hash: this.hashToken(session.token),
          expires_at: session.expires,
        });
        this.setCookie(res, session, kind);               //* sets cookies and send to client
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
  async validate(req: Request, kind: SessionKind = 'user'): Promise<AuthUser | null> {
    const token = this.token(req, kind);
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

  async revoke(req: Request, res: Response, kind: SessionKind = 'user'): Promise<void> {
    const token = this.token(req, kind);
    if (token) await this.authRepository.deleteSession(this.hashToken(token));
    res.clearCookie(sessionCookies[kind], { path: '/' });
  }

  private generateSession() {
    const token = randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + (Number(process.env.SESSION_EXP_DAYS) || 7) * 24 * 60 * 60 * 1000);
    return { token, expires };
  }

  //? Sets the session cookie on the response with the given session token and expiration.
  private setCookie(res: Response, session: { token: string; expires: Date }, kind: SessionKind) {
    res.cookie(sessionCookies[kind], session.token, {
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

  private token(req: Request, kind: SessionKind) {
    const prefix = `${sessionCookies[kind]}=`;
    return req.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length);
  }
}