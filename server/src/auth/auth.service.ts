import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import type { Request, Response } from 'express';
import { AuthRepository } from './auth.repository.js';
import { AUTH_CONFIG } from '../config/auth.config.js';
import type { AuthConfig } from '../config/auth.config.js';
import { SessionService } from './session.service.js';
import type { AuthUser } from './session.service.js';
import { PasswordService } from './password.service.js';
import { normalizeEmail } from './auth.validation.js';
import type { Credentials, Registration } from '../common/pipes/auth.pipes.js';
import { accountLoginAttemptLimit, RateLimitService } from '../common/middleware/rateLimit.middleware.js';
import type { LockStatus } from '../common/middleware/rateLimit.middleware.js';
import { EmailVerificationService } from './email-verification.service.js';

export type { AuthUser } from './session.service.js';

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  constructor(
    private readonly authRepository: AuthRepository,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    private readonly sessionService: SessionService,
    private readonly passwords: PasswordService,
    private readonly rates: RateLimitService,
    private readonly emailVerification: EmailVerificationService,
  ) {}



  async onApplicationBootstrap(): Promise<void> {
    const { username, password } = this.bootstrapCredentials(
      this.config.superadmin,
    );
    const email = normalizeEmail(this.config.superadmin.email);
    await this.authRepository.ensureSuperadmin({
      username,
      email,
      ...await this.passwords.createHash(password),
    });
  }



  private bootstrapCredentials(body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      !('username' in body) ||
      !('password' in body) ||
      typeof body.username !== 'string' ||
      typeof body.password !== 'string' ||
      !/^[a-zA-Z0-9_.-]{3,64}$/.test(body.username) ||
      body.password.length < 8 ||
      body.password.length > 256
    ) {
      throw new BadRequestException(
        'Username must be 3-64 letters, numbers, dots, underscores or hyphens; password must be 8-256 characters.',
      );
    }
    return { username: body.username, password: body.password };
  }



  //? Register a new user (unverified) (Phase 1)
  async register({ username, email, password }: Registration) {
    try {
      return await this.emailVerification.register({ username, email, ...await this.passwords.createHash(password) });
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        error.driverError &&
        typeof error.driverError === 'object' &&
        'code' in error.driverError &&
        error.driverError.code === '23505' &&
        'constraint' in error.driverError
      ) {
        if (error.driverError.constraint === 'users_email_key') {
          throw new ConflictException('Email is already in use.');            //* It throws a 409 Conflict if the email is taken.
        }
      }
      throw error;
    }
  }

  async login({ email, password }: Credentials, res: Response) {
    const account = this.rates.accountRateLimiter;
    this.requireAccountUnlocked(await account.isAccountLocked(email));
    const user = await this.authRepository.findUserByEmail(email);
    if (
      !user ||
      !await this.passwords.matches(password, user)
    ) {
      const failure = await account.recordFailedAttempt(email);
      this.requireAccountUnlocked(failure);
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Invalid email or password.',
        error: 'Unauthorized',
        remainingAttempts: failure.remainingAttempts,
      });
    }
    this.requireAccountUnlocked(await account.clearFailedAttempts(email));
    if (!user.email_verified) {
      throw new ForbiddenException({ message: 'Please verify your email before signing in.', code: 'EMAIL_UNVERIFIED' });
    }
    await this.sessionService.createSession(user.id, res, user.password_hash);
    return { public_id: user.public_id, username: user.username, remainingAttempts: accountLoginAttemptLimit };
  }

  //? Private methods can only be accessed within this class and are used for internal logic.
  private requireAccountUnlocked(status: LockStatus): void {
    if (status.locked) {
      throw new HttpException({
        statusCode: 429, success: false,
        message: 'Account temporarily locked due to too many failed login attempts.',
        retryAfterSeconds: status.retryAfterSeconds,
        remainingAttempts: 0,
      }, 429);
    }
  }

  //? AuthGuard uses these (requireUser and current) method to get the currently authenticated user from the request.
  current(req: Request): Promise<AuthUser | null> {
    return this.sessionService.validate(req);
  }

  async requireUser(req: Request): Promise<AuthUser> {
    const user = await this.current(req);
    if (!user) throw new UnauthorizedException('Please sign in.');
    /*
     * By default NestJS return something similar to :  
     *    {
     *      "message": "Please sign in.",
     *      "error": "Unauthorized",
     *      "statusCode": 401
     *    }
     */
    return user;
  }

  //? Logs out the currently authenticated user by revoking their session.
  async logout(req: Request, res: Response) {
    await this.sessionService.revoke(req, res);
    return { success: true };
  }
}
