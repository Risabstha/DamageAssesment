import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { QueryFailedError } from 'typeorm';
import { AUTH_CONFIG } from '../config/auth.config.js';
import type { AuthConfig } from '../config/auth.config.js';
import type { NewUser } from './auth.repository.js';
import type { EmailInput, VerificationInput } from '../common/pipes/auth.pipes.js';
import { EmailVerificationRepository } from './email-verification.repository.js';
import { EmailVerificationMailService } from './email-verification-mail.service.js';
import { RateLimitService } from '../common/middleware/rateLimit.middleware.js';

@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);

  constructor(
    private readonly repository: EmailVerificationRepository,
    private readonly mail: EmailVerificationMailService,
    private readonly rates: RateLimitService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  //? Handles the registration of a new user, generating a verification token and sending a verification email.
  async register(userData: NewUser) {
    const existing = await this.repository.findUser(userData.email);
    if (existing) this.registeredConflict(existing.email_verified);
    await this.checkResendLimit(userData.email);
    const token = this.newToken();                                          //* this.newToken() means newToken method is in same class, + generates a new verification token and URL
    let user: Pick<NewUser, 'email' | 'username'>;
    try {
      user = await this.repository.createUser(userData, token.record);      //* Creates a new user in the repository with the generated verification token
    } catch (error: unknown) {
      if (!(error instanceof QueryFailedError) || !error.driverError
        || typeof error.driverError !== 'object'
        || !('code' in error.driverError) || error.driverError.code !== '23505'
        || !('constraint' in error.driverError) || error.driverError.constraint !== 'users_email_key')
        throw error;
      const competing = await this.repository.findUser(userData.email);
      this.registeredConflict(competing?.email_verified ?? true);
    }
    try {
      await this.mail.send(user.email, user.username, token.link);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      throw new ServiceUnavailableException('Verification email could not be sent. Request a new verification email later.');
    }
    return { success: true, message: 'Check your email to verify your account before signing in.' };
  }

  private registeredConflict(verified: boolean): never {
    if (!verified) throw new ConflictException({
      message: 'This email is already registered but not verified. Request a verification email.',
      code: 'EMAIL_UNVERIFIED',
    });
    throw new ConflictException('Email is already in use.'); //* Returns 409 when the email belongs to a verified account.
  }

  //? Verifies the email using the provided token, ensuring it is valid and not expired.
  async verify({ token }: VerificationInput) {
    const hash = createHash('sha256').update(token).digest('hex');
    const result = await this.repository.consume(hash);
    if (result === 'expired')
      throw new BadRequestException({ message: 'This verification link has expired. Request a new one.', code: 'VERIFICATION_EXPIRED' });
    if (result !== 'success')
      throw new BadRequestException({ message: 'This verification link is invalid or has already been used.', code: 'VERIFICATION_INVALID' });
    return { success: true, message: 'Email verified. You can now sign in.' };
  }

  //? Resends the verification email to the specified email address, respecting rate limits.
  async resend({ email }: EmailInput) {
    await this.checkResendLimit(email);
    const issued = await this.repository.replaceToken(email, () => this.newToken());    //* if email is verified or doesn't exist => sends null , if email exist and unverified sends verification-link and mail 
    if (issued) {
      try {
        await this.mail.send(issued.user.email, issued.user.username, issued.link);
      } catch (error) {
        if (!(error instanceof ServiceUnavailableException)) throw error;
        this.logger.warn('Verification resend delivery failed; the recipient can request another email later.');
      }
    }
    return { success: true, message: 'If this email belongs to an unverified account, a verification email may have been sent. Check your inbox or try again later.' };
  }

  private async checkResendLimit(email: string) {
    const limit = await this.rates.verificationResendRateLimiter.record(email);
    if (limit.locked) throw new HttpException({
      statusCode: 429, message: 'Too many verification requests. Please try again later.',
      retryAfterSeconds: limit.retryAfterSeconds,
    }, 429);
    const cooldown = await this.rates.verificationResendRateLimiter.reserveCooldown(email);
    if (cooldown.locked) throw new HttpException({
      statusCode: 429, message: 'Please wait before requesting another verification email.',
      retryAfterSeconds: cooldown.retryAfterSeconds,
    }, 429);
  }

  //? Generates a new verification token and its corresponding URL for email verification.
  private newToken() {
    const raw = randomBytes(32).toString('hex');
    const url = new URL('/verify-email', this.config.frontendUrl);
    url.searchParams.set('token', raw);
    return {
      link: url.toString(),
      record: { token_hash: createHash('sha256').update(raw).digest('hex'), expires_at: new Date(Date.now() + 30 * 60_000) },
    };
  }
}
