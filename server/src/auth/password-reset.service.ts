import { BadRequestException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { AUTH_CONFIG } from '../config/auth.config.js';
import type { AuthConfig } from '../config/auth.config.js';
import type { EmailInput, OtpInput, ResetInput } from '../common/pipes/auth.pipes.js';
import { AuthRepository, CredentialsChangedError } from './auth.repository.js';
import { PasswordService } from './password.service.js';
import { RedisStore } from '../config/redis.store.js';
import { PasswordResetMailService } from './password-reset-mail.service.js';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly store: RedisStore,
    private readonly mail: PasswordResetMailService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  //? Requests a one-time password (OTP) for password reset and sends it to the user's email if the account exists.
  async requestOTP({ email }: EmailInput) {
    const user = await this.repository.findUserByEmail(email);
    const otp = randomInt(100000, 1000000).toString();                  //* Generates 6 digit random number as OTP
    const challenge = {
      otpHash: this.otpHash(email, otp),                                //* Hash of the OTP combined with the email for secure storage in redis
      publicId: user?.public_id ?? '', 
      passwordFingerprint: user ? this.hash(user.password_hash) : '',   //*  the saved fingerprint is compared against the current password hash’s fingerprint. If the password changed after the OTP was requested, the reset token is rejected.
      attempts: 0,
    };
    const emailKey = this.emailKey(email);
    const issued = await this.store.issue(emailKey, challenge);         //* issue stores new OTP and return "True"    |||  and also helps verify if the OTP is already sent (150 sec cooldown) and return "False"
    if (issued && user) {
      try {
        await this.mail.sendOtp(user.email, otp, user.username);
      } catch (error) {
        await this.store.cancel(emailKey, challenge);
        throw error;
      }
    }
    return {
      success: true,
      message: 'If an account with this email exists, a reset code has been sent. Check your email or wait for the current reset request to expire.',
    };
  }

  async verify({ email, otp }: OtpInput) {
    const resetToken = randomBytes(32).toString('hex');
    const result = await this.store.verify(this.emailKey(email), this.otpHash(email, otp), this.hash(resetToken));
    if (result.status === 2) {
      throw new HttpException({
        statusCode: 429, message: 'Too many incorrect OTP attempts. Wait for the code to expire.',
        retryAfterSeconds: result.retryAfterSeconds,
      }, 429);
    }
    if (result.status !== 1) throw new UnauthorizedException('Invalid or expired OTP.');
    return { success: true, resetToken, expiresIn: 300 };
  }

  async reset({ email, resetToken, newPassword: password }: ResetInput) {
    const grant = await this.store.consume(this.emailKey(email), this.hash(resetToken));
    if (!grant) throw new UnauthorizedException('Invalid or expired reset token.');
    const user = await this.repository.findUserByEmail(email);
    if (!user || user.public_id !== grant.publicId || this.hash(user.password_hash) !== grant.passwordFingerprint) {
      throw new UnauthorizedException('Invalid or expired reset token.');
    }
    if (await this.passwords.matches(password, user)) {
      throw new BadRequestException('New password cannot be the same as the current password. Request a new reset code.');
    }
    try {
      await this.repository.resetPassword(user.id, user.password_hash, await this.passwords.createHash(password));
    } catch (error) {
      if (error instanceof CredentialsChangedError) throw new UnauthorizedException('Invalid or expired reset token.');
      throw error;
    }
    let notificationSent = true;
    try {
      await this.mail.sendConfirmation(user.email, user.username);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      this.logger.warn('Password reset completed, but the confirmation email could not be delivered.');
      notificationSent = false;
    }
    return {
      success: true, notificationSent,
      message: 'Password reset successfully. Sign in with your new password.',
    };
  }

  //? emailKey :-  gives the email a hidden label for Redis.
  private emailKey(email: string): string {
    return createHmac('sha256', this.config.pepper).update(`password-reset-email:${email}`).digest('hex');        //* createHmac = fingerprint using the input + your secret pepper.
  }

  //? otpHash :-  stores a fingerprint of the OTP instead of the actual code in Redis for secure verification.
  private otpHash(email: string, otp: string): string {
    return createHmac('sha256', this.config.pepper).update(`password-reset-otp:${email}:${otp}`).digest('hex');
  }

  //? hash :- fingerprints a reset token or the stored Argon2 password hash.
  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');                                                      //* createHash = fingerprint using only the input.
  }
}
