import { BadRequestException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { AUTH_CONFIG } from './auth.config.js';
import type { AuthConfig } from './auth.config.js';
import { normalizeEmail, validatePassword } from './auth.validation.js';
import { AuthRepository, CredentialsChangedError } from './auth.repository.js';
import { PasswordService } from './password.service.js';
import { PasswordResetStore } from './password-reset.store.js';
import { PasswordResetMailService } from './password-reset-mail.service.js';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly store: PasswordResetStore,
    private readonly mail: PasswordResetMailService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  //? Requests a one-time password (OTP) for password reset and sends it to the user's email if the account exists.
  async requestOTP(body: unknown) {
    const email = this.emailFromBody(body);
    const user = await this.repository.findUserByEmail(email);
    const otp = randomInt(100000, 1000000).toString();                  //* Generates 6 digit random number as OTP
    const challenge = {
      otpHash: this.otpHash(email, otp),                                //* Hash of the OTP combined with the email for secure storage in redis
      publicId: user?.public_id ?? '', 
      passwordFingerprint: user ? this.hash(user.password_hash) : '',   //*  the saved fingerprint is compared against the current password hash’s fingerprint. If the password changed after the OTP was requested, the reset token is rejected.
      attempts: 0,
    };
    const emailKey = this.emailKey(email);
    const issued = await this.store.issue(emailKey, challenge);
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

  async verify(body: unknown) {
    const email = this.emailFromBody(body);
    if (!body || typeof body !== 'object' || !('otp' in body) ||
        typeof body.otp !== 'string' || !/^\d{6}$/.test(body.otp.trim())) {
      throw new BadRequestException('OTP must contain exactly six digits.');
    }
    const resetToken = randomBytes(32).toString('hex');
    const result = await this.store.verify(this.emailKey(email), this.otpHash(email, body.otp.trim()), this.hash(resetToken));
    if (result.status === 2) {
      throw new HttpException({
        statusCode: 429, message: 'Too many incorrect OTP attempts. Wait for the code to expire.',
        retryAfterSeconds: result.retryAfterSeconds,
      }, 429);
    }
    if (result.status !== 1) throw new UnauthorizedException('Invalid or expired OTP.');
    return { success: true, resetToken, expiresIn: 300 };
  }

  async reset(body: unknown) {
    const email = this.emailFromBody(body);
    if (!body || typeof body !== 'object' ||
        !('resetToken' in body) || typeof body.resetToken !== 'string' || !/^[0-9a-f]{64}$/.test(body.resetToken) ||
        !('newPassword' in body) || typeof body.newPassword !== 'string' || !body.newPassword ||
        !('confirmPassword' in body) || typeof body.confirmPassword !== 'string' || !body.confirmPassword) {
      throw new BadRequestException('A reset token, newPassword and confirmPassword are required.');
    }
    const password = validatePassword(body.newPassword, body.confirmPassword);
    const grant = await this.store.consume(this.emailKey(email), this.hash(body.resetToken));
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

  private emailFromBody(body: unknown): string {
    if (!body || typeof body !== 'object' || !('email' in body)) {
      throw new BadRequestException('A valid email address is required.');
    }
    return normalizeEmail(body.email);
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
