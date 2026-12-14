import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuthRepository } from './auth.repository.js';

//? Scheduled to cleanup expired session_tokens from table
@Injectable()
export class SessionCleanupService {
  constructor(private readonly authRepository: AuthRepository) {}

  @Cron('0 0 */2 * * *', {
    name: 'expired-session-cleanup',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  async deleteExpiredSessions(): Promise<void> {
    await this.authRepository.deleteExpiredSessions(new Date());
  }
}