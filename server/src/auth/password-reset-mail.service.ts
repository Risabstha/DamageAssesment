import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { PASSWORD_RESET_CONFIG } from './password-reset.config.js';
import type { PasswordResetConfig } from './password-reset.config.js';

export const PASSWORD_RESET_MAIL_TRANSPORT = Symbol('PASSWORD_RESET_MAIL_TRANSPORT');

export function passwordResetTransport(config: PasswordResetConfig): Transporter {
  return nodemailer.createTransport({
    service: config.email.service,
    auth: { user: config.email.user, pass: config.email.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
}

@Injectable()
export class PasswordResetMailService {
  private readonly logger = new Logger(PasswordResetMailService.name);

  constructor(
    @Inject(PASSWORD_RESET_MAIL_TRANSPORT) private readonly transport: Transporter,
    @Inject(PASSWORD_RESET_CONFIG) private readonly config: PasswordResetConfig,
  ) {}

  async sendOtp(email: string, otp: string, username: string): Promise<void> {
    await this.send(email, 'Password reset OTP - Damage Assessment',
      `Hi ${username},\n\nYour password reset code is ${otp}.\nIt expires in 2 minutes 30 seconds.\n\nIf you did not request this, ignore this email.`);
  }

  async sendConfirmation(email: string, username: string): Promise<void> {
    await this.send(email, 'Password changed - Damage Assessment',
      `Hi ${username},\n\nYour password has been reset and all existing sessions have been revoked.\nSign in again with your new password.\n\nIf you did not make this change, contact your administrator.`);
  }

  private async send(to: string, subject: string, text: string): Promise<void> {
    try {
      const result = await this.transport.sendMail({ from: this.config.email.user, to, subject, text });
      if (!Array.isArray(result.accepted) || result.accepted.length === 0 || result.rejected?.length) {
        throw new Error('Mail provider did not accept the message.');
      }
    } catch {
      this.logger.error('Password reset email delivery failed.');
      throw new ServiceUnavailableException('Password reset email delivery is unavailable. Please try again.');
    }
  }
}
