import { BadRequestException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { AUTH_CONFIG } from './auth.config.js';
import type { AuthConfig } from './auth.config.js';
import type { NewUser } from './auth.repository.js';
import { normalizeEmail } from './auth.validation.js';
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

  async register(userData: NewUser) {
    const token = this.newToken();
    const user = await this.repository.createUser(userData, token.record);
    try {
      await this.mail.send(user.email, user.username, token.link);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      throw new ServiceUnavailableException('Account created, but the verification email could not be sent. Request a new verification email.');
    }
    return { success: true, message: 'Account created. Check your email to verify your account before signing in.' };
  }

  async verify(body: unknown) {
    if (!body || typeof body !== 'object' || !('token' in body) ||
      typeof body.token !== 'string' || !/^[0-9a-f]{64}$/.test(body.token)) {
      throw new BadRequestException({ message: 'Invalid verification link.', code: 'VERIFICATION_INVALID' });
    }
    const hash = createHash('sha256').update(body.token).digest('hex');
    const result = await this.repository.consume(hash);
    if (result === 'expired')
      throw new BadRequestException({ message: 'This verification link has expired. Request a new one.', code: 'VERIFICATION_EXPIRED' });
    if (result !== 'success')
      throw new BadRequestException({ message: 'This verification link is invalid or has already been used.', code: 'VERIFICATION_INVALID' });
    return { success: true, message: 'Email verified. You can now sign in.' };
  }

  async resend(body: unknown) {
    if (!body || typeof body !== 'object' || !('email' in body))
      throw new BadRequestException('A valid email address is required.');
    const email = normalizeEmail(body.email);
    const limit = await this.rates.verificationResendRateLimiter.record(email);
    if (limit.locked) throw new HttpException({
      statusCode: 429, message: 'Too many verification requests. Please try again later.',
      retryAfterSeconds: limit.retryAfterSeconds,
    }, 429);
    const issued = await this.repository.replaceToken(email, () => this.newToken());
    if (issued) {
      try {
        await this.mail.send(issued.user.email, issued.user.username, issued.link);
      } catch (error) {
        if (!(error instanceof ServiceUnavailableException)) throw error;
        this.logger.warn('Verification resend delivery failed; the recipient can request another email later.');
      }
    }
    return { success: true, message: 'If this address is eligible, a verification email has been sent. Check your inbox or try again later.' };
  }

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
