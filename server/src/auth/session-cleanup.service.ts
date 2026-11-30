import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuthRepository } from './auth.repository.js';

@Injectable()
export class SessionCleanupService {
  constructor(private readonly authRepository: AuthRepository) {}

  @Cron('0 0 */6 * * *', {
    name: 'expired-session-cleanup',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  async deleteExpiredSessions(): Promise<void> {
    await this.authRepository.deleteExpiredSessions(new Date());
  }
}