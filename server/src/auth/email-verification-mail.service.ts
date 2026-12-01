import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Transporter } from 'nodemailer';
import { PASSWORD_RESET_MAIL_TRANSPORT } from './password-reset-mail.service.js';
import { PASSWORD_RESET_CONFIG } from './password-reset.config.js';
import type { PasswordResetConfig } from './password-reset.config.js';

@Injectable()
export class EmailVerificationMailService {
  private readonly logger = new Logger(EmailVerificationMailService.name);

  constructor(
    @Inject(PASSWORD_RESET_MAIL_TRANSPORT) private readonly transport: Transporter,
    @Inject(PASSWORD_RESET_CONFIG) private readonly config: PasswordResetConfig,
  ) {}

  async send(to: string, username: string, link: string): Promise<void> {
    try {
      const result = await this.transport.sendMail({
        from: this.config.email.user, to, subject: 'Verify your email - Damage Assessment',
        text: `Hi ${username},\n\nConfirm your email address to activate your Damage Assessment account:\n\n${link}\n\nThis link expires in 30 minutes. If you did not create an account, you can ignore this email.`,
      });
      if (!Array.isArray(result.accepted) || result.accepted.length === 0 || result.rejected?.length)
        throw new Error('Mail provider did not accept the message.');
    } catch {
      this.logger.error('Verification email delivery failed.');
      throw new ServiceUnavailableException('Verification email delivery is unavailable.');
    }
  }
}
