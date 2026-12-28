import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DataSource } from 'typeorm';
import type { DataSourceOptions } from 'typeorm';
import { databaseOptions } from '../src/database/database.options.js';
import type { AuthConfig } from '../src/config/auth.config.js';
import type { RedisConfig } from '../src/config/redis.config.js';
import type { RateLimitService } from '../src/common/middleware/rateLimit.middleware.js';
import type { RedisStore } from '../src/config/redis.store.js';

export const testAuthProfiles = {
  getAuthSession: async () => null,
  setAuthSession: async () => {},
  deleteAuthSession: async () => {},
  invalidateAuthSessionsForUser: async () => {},
} satisfies Pick<RedisStore, 'getAuthSession' | 'setAuthSession' | 'deleteAuthSession' | 'invalidateAuthSessionsForUser'>;

export const testRateLimits = {
  key: (category: string, identifier: string) => `${category}:${identifier}`,
  incrementIp: async (_key: string, windowMs: number) =>
    ({ totalHits: 1, resetTime: new Date(Date.now() + windowMs) }),
  decrementIp: async () => {},
  resetIp: async () => {},
  accountRateLimiter: {
    isAccountLocked: async () => ({ locked: false, retryAfterSeconds: 0 }),
    recordFailedAttempt: async () => ({ locked: false, retryAfterSeconds: 0, remainingAttempts: 4 }),
    clearFailedAttempts: async () => ({ locked: false, retryAfterSeconds: 0 }),
  },
  adminAccountRateLimiter: {
    isAdminAccountLocked: async () => ({ locked: false, retryAfterSeconds: 0 }),
    recordAdminFailedAttempt: async () => ({ locked: false, retryAfterSeconds: 0, remainingAttempts: 4 }),
    clearAdminFailedAttempts: async () => ({ locked: false, retryAfterSeconds: 0 }),
  },
  verificationResendRateLimiter: {
    record: async () => ({ locked: false, retryAfterSeconds: 0 }),
    reserveCooldown: async () => ({ locked: false, retryAfterSeconds: 0 }),
  },
} satisfies Pick<RateLimitService, 'key' | 'incrementIp' | 'decrementIp' | 'resetIp' | 'accountRateLimiter' | 'adminAccountRateLimiter' | 'verificationResendRateLimiter'>;

export const testRedisConfig: RedisConfig = {
  redis: { host: '127.0.0.1', port: 6379 },
  email: { service: 'gmail', user: 'test@example.com', password: 'test-only-mail-password' },
};

export const testAuthConfig: AuthConfig = {
  pepper: 'test-only-pepper-not-for-production',
  frontendUrl: 'http://localhost:5173',
  superadmin: {
    username: 'testsuperadmin',
    email: 'testsuperadmin@example.com',
    password: 'test-only-superadmin-password',
  },
};

export async function createTestDatabase(migrations?: DataSourceOptions['migrations']) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const dataSource = new DataSource({
    ...databaseOptions(process.env),
    ...(migrations ? { migrations } : {}),
    schema,
    migrationsRun: false,
  });
  await dataSource.initialize();
  await dataSource.query(`CREATE SCHEMA "${schema}"`);
  try {
    await dataSource.runMigrations();
  } catch (error) {
    await dataSource.query(`DROP SCHEMA "${schema}" CASCADE`);
    await dataSource.destroy();
    throw error;
  }
  return dataSource;
}

export async function closeTestDatabase(dataSource: DataSource) {
  if (dataSource.options.type !== 'postgres' || !dataSource.options.schema?.startsWith('test_')) {
    throw new Error('Refusing to clean up a non-test PostgreSQL schema.');
  }
  try {
    await dataSource.query(`DROP SCHEMA "${dataSource.options.schema}" CASCADE`);
  } finally {
    await dataSource.destroy();
  }
}
