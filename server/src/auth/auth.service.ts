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
import { AUTH_CONFIG } from './auth.config.js';
import type { AuthConfig } from './auth.config.js';
import { SessionService } from './session.service.js';
import type { AuthUser } from './session.service.js';
import { PasswordService } from './password.service.js';
import { normalizeEmail, validatePassword } from './auth.validation.js';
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

  //? Validates and extracts registration credentials from the request body.
  private registrationCredentials(body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      !('username' in body) ||
      typeof body.username !== 'string' ||
      !body.username.trim() ||
      !('email' in body) ||
      typeof body.email !== 'string' ||
      !body.email.trim() ||
      !('password' in body) ||
      typeof body.password !== 'string' ||
      !body.password.trim() ||
      !('confirmPassword' in body) ||
      typeof body.confirmPassword !== 'string' ||
      !body.confirmPassword.trim()
    ) {
      throw new BadRequestException(
        'All fields are required (username, email, password, confirmPassword).',
      );
    }
    const username = body.username.trim();
    if (username.length < 3 || username.length > 50) {
      throw new BadRequestException(
        'Username must be between 3 and 50 characters.',
      );
    }
    if (!/^[a-zA-Z0-9_ ]+$/.test(username)) {
      throw new BadRequestException(
        'Username can only contain letters, numbers, underscores and spaces.',
      );
    }
    const email = normalizeEmail(body.email);
    const { password, confirmPassword } = body;
    validatePassword(password, confirmPassword);
    return { username, email, password };
  }

  private loginCredentials(body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      !('email' in body) ||
      typeof body.email !== 'string' ||
      !body.email.trim()
    ) {
      throw new BadRequestException('Email cannot be empty.');
    }
    if (
      !('password' in body) ||
      typeof body.password !== 'string' ||
      !body.password.trim()
    ) {
      throw new BadRequestException('Password cannot be empty.');
    }
    if (body.password.length > 256) {
      throw new BadRequestException('Password must be at most 256 characters.');
    }
    return { email: normalizeEmail(body.email), password: body.password };
  }


  async register(body: unknown) {
    const { username, email, password } = this.registrationCredentials(body);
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

  async login(body: unknown, res: Response) {
    const { email, password } = this.loginCredentials(body);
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

  current(req: Request): Promise<AuthUser | null> {
    return this.sessionService.validate(req);
  }

  async requireUser(req: Request): Promise<AuthUser> {
    const user = await this.current(req);
    if (!user) throw new UnauthorizedException('Please sign in.');
    return user;
  }

  async logout(req: Request, res: Response) {
    await this.sessionService.revoke(req, res);
    return { success: true };
  }
}
