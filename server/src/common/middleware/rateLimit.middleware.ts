import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { IncrementResponse, RateLimitRequestHandler, Store } from 'express-rate-limit';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { AUTH_CONFIG } from '../../config/auth.config.js';
import type { AuthConfig } from '../../config/auth.config.js';
import { normalizeEmail } from '../../auth/auth.validation.js';
import { PasswordResetStore } from '../../auth/password-reset.store.js';

interface IpPolicy {
  name: string;
  windowMs: number;
  limit: number;
  skipSuccessfulRequests: boolean;
}

export const userLoginRateLimiter: IpPolicy = {
  name: 'user-login', windowMs: 600_000, limit: 15, skipSuccessfulRequests: true,
};
export const accountLoginAttemptLimit = 5;
export const userRegisterRateLimiter: IpPolicy = {
  name: 'user-register', windowMs: 1_800_000, limit: 15, skipSuccessfulRequests: false,
};
export const userForgetPasswordRateLimiter: IpPolicy = {
  name: 'user-forget-password', windowMs: 1_800_000, limit: 15, skipSuccessfulRequests: false,
};
export const userVerifyEmailRateLimiter: IpPolicy = {
  name: 'user-verify-email', windowMs: 1_800_000, limit: 15, skipSuccessfulRequests: false,
};
export const userResendVerificationRateLimiter: IpPolicy = {
  name: 'user-resend-verification', windowMs: 1_800_000, limit: 15, skipSuccessfulRequests: false,
};

export interface LockStatus {
  locked: boolean;
  retryAfterSeconds: number;
  remainingTime?: number;
}

export interface RecordResult extends LockStatus {
  remainingAttempts?: number;
  remainingUpdates?: number;
  lockDuration?: number;
}

const incrementIpScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
  return {count, redis.call('PTTL', KEYS[1])}
`;
const decrementIpScript = `
  local count = tonumber(redis.call('GET', KEYS[1]) or '0')
  if count > 0 then redis.call('DECR', KEYS[1]) end
  return 0
`;
const checkLockScript = `
  if redis.call('HGET', KEYS[1], 'locked') == '1' then
    return {1, redis.call('PTTL', KEYS[1])}
  end
  return {0, 0}
`;
const recordActionScript = `
  if redis.call('HGET', KEYS[1], 'locked') == '1' then
    return {1, 0, redis.call('PTTL', KEYS[1])}
  end
  local count = redis.call('HINCRBY', KEYS[1], 'count', 1)
  local locked = 0
  if count >= tonumber(ARGV[1]) then locked = 1 end
  redis.call('HSET', KEYS[1], 'locked', locked)
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  return {locked, math.max(0, tonumber(ARGV[1]) - count), redis.call('PTTL', KEYS[1])}
`;
const clearFailuresScript = `
  if redis.call('HGET', KEYS[1], 'locked') == '1' then
    return {1, redis.call('PTTL', KEYS[1])}
  end
  redis.call('DEL', KEYS[1])
  return {0, 0}
`;

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);

  constructor(
    private readonly redis: PasswordResetStore,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  readonly accountRateLimiter = {
    isAccountLocked: (email: string) => this.checkLock(this.key('account-login', normalizeEmail(email))),
    recordFailedAttempt: (email: string) =>
      this.recordAction(this.key('account-login', normalizeEmail(email)), 600_000, accountLoginAttemptLimit, 'remainingAttempts'),
    clearFailedAttempts: async (email: string): Promise<LockStatus> =>
      this.lockStatus(await this.evaluate(clearFailuresScript, this.key('account-login', normalizeEmail(email)))),
  };

  readonly userAccountActionRateLimiter = {
    isProfileUpdateLocked: (userId: number | string) => this.checkLock(this.key('profile-update', String(userId))),
    recordProfileUpdateSuccess: (userId: number | string) =>
      this.recordAction(this.key('profile-update', String(userId)), 10_800_000, 10, 'remainingUpdates'),
    isPasswordFailureLocked: (userId: number | string) => this.checkLock(this.key('password-failure', String(userId))),
    recordPasswordFailure: (userId: number | string) =>
      this.recordAction(this.key('password-failure', String(userId)), 900_000, 5, 'remainingAttempts'),
    clearPasswordFailures: async (userId: number | string): Promise<void> => {
      await this.evaluate("return redis.call('DEL', KEYS[1])", this.key('password-failure', String(userId)));
    },
    isPasswordSuccessLocked: (userId: number | string) => this.checkLock(this.key('password-success', String(userId))),
    recordPasswordSuccess: (userId: number | string) =>
      this.recordAction(this.key('password-success', String(userId)), 86_400_000, 4, 'remainingUpdates'),
  };

  readonly verificationResendRateLimiter = {
    record: (email: string) =>
      this.recordAction(this.key('verification-resend-email', normalizeEmail(email)), 1_800_000, 6, 'remainingAttempts'),
  };

  key(category: string, identifier: string): string {
    const digest = createHmac('sha256', this.config.pepper)
      .update(`rate-limit:${category}:${identifier}`).digest('hex');
    return `damage_assessment:rate_limit:${category}:${digest}`;
  }

  async incrementIp(key: string, windowMs: number): Promise<IncrementResponse> {
    const result = await this.evaluate(incrementIpScript, key, [String(windowMs)]);
    if (!Array.isArray(result) || result.length !== 2 ||
        typeof result[0] !== 'number' || result[0] < 1 ||
        typeof result[1] !== 'number' || result[1] < 0) {
      throw new Error('Invalid Redis IP rate-limit counter.');
    }
    return { totalHits: result[0], resetTime: new Date(Date.now() + result[1]) };
  }

  async decrementIp(key: string): Promise<void> {
    await this.evaluate(decrementIpScript, key);
  }

  async resetIp(key: string): Promise<void> {
    await this.evaluate("return redis.call('DEL', KEYS[1])", key);
  }

  private async checkLock(key: string): Promise<LockStatus> {
    return this.lockStatus(await this.evaluate(checkLockScript, key));
  }

  private async recordAction(
    key: string, durationMs: number, limit: number, label: 'remainingAttempts' | 'remainingUpdates',
  ): Promise<RecordResult> {
    const result = await this.evaluate(recordActionScript, key, [String(limit), String(durationMs)]);
    if (!Array.isArray(result) || result.length !== 3 ||
        typeof result[1] !== 'number' || result[1] < 0) {
      throw new Error('Invalid Redis account-action counter.');
    }
    const status = this.lockStatus([result[0], result[2]]);
    return { ...status, [label]: result[1], lockDuration: status.remainingTime };
  }

  private lockStatus(result: unknown): LockStatus {
    if (!Array.isArray(result) || result.length !== 2 ||
        (result[0] !== 0 && result[0] !== 1) ||
        typeof result[1] !== 'number' || result[1] < 0) {
      throw new Error('Invalid Redis account lock state.');
    }
    if (result[0] === 0) return { locked: false, retryAfterSeconds: 0 };
    const retryAfterSeconds = Math.max(1, Math.ceil(result[1] / 1000));
    return { locked: true, retryAfterSeconds, remainingTime: Math.ceil(retryAfterSeconds / 60) };
  }

  private async evaluate(script: string, key: string, args: string[] = []): Promise<unknown> {
    try {
      return await this.redis.client.eval(script, { keys: [key], arguments: args });
    } catch {
      this.logger.error('Redis rate-limit operation failed.');
      throw new ServiceUnavailableException('Rate limiting is unavailable. Please try again.');
    }
  }
}

class RedisIpStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;

  constructor(private readonly service: RateLimitService, private readonly policy: IpPolicy) {
    this.prefix = `damage_assessment:rate_limit:${policy.name}:`;
  }

  increment(key: string): Promise<IncrementResponse> {
    return this.service.incrementIp(this.service.key(this.policy.name, key), this.policy.windowMs);
  }

  decrement(key: string): Promise<void> {
    return this.service.decrementIp(this.service.key(this.policy.name, key));
  }

  resetKey(key: string): Promise<void> {
    return this.service.resetIp(this.service.key(this.policy.name, key));
  }
}

@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  private readonly logger = new Logger(RateLimitMiddleware.name);
  readonly userLoginRateLimiter: RateLimitRequestHandler;
  readonly userRegisterRateLimiter: RateLimitRequestHandler;
  readonly userForgetPasswordRateLimiter: RateLimitRequestHandler;
  readonly userVerifyEmailRateLimiter: RateLimitRequestHandler;
  readonly userResendVerificationRateLimiter: RateLimitRequestHandler;

  constructor(service: RateLimitService) {
    this.userLoginRateLimiter = this.createLimiter(service, userLoginRateLimiter);
    this.userRegisterRateLimiter = this.createLimiter(service, userRegisterRateLimiter);
    this.userForgetPasswordRateLimiter = this.createLimiter(service, userForgetPasswordRateLimiter);
    this.userVerifyEmailRateLimiter = this.createLimiter(service, userVerifyEmailRateLimiter);
    this.userResendVerificationRateLimiter = this.createLimiter(service, userResendVerificationRateLimiter);
  }

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    if (req.method !== 'POST') return next();
    const path = req.originalUrl.split('?')[0].toLowerCase().replace(/\/+$/, '');
    if (path === '/api/auth/login') await this.userLoginRateLimiter(req, res, next);
    else if (path === '/api/auth/register') await this.userRegisterRateLimiter(req, res, next);
    else if (path === '/api/auth/verify-email') await this.userVerifyEmailRateLimiter(req, res, next);
    else if (path === '/api/auth/resend-verification') await this.userResendVerificationRateLimiter(req, res, next);
    else if (['/api/auth/forgetpassword', '/api/auth/resendotp', '/api/auth/verifyotp', '/api/auth/resetpassword'].includes(path)) {
      await this.userForgetPasswordRateLimiter(req, res, next);
    } else next();
  }

  private createLimiter(service: RateLimitService, policy: IpPolicy): RateLimitRequestHandler {
    return rateLimit({
      windowMs: policy.windowMs,
      limit: policy.limit,
      skipSuccessfulRequests: policy.skipSuccessfulRequests,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      passOnStoreError: false,
      store: new RedisIpStore(service, policy),
      keyGenerator: req => {
        const ip = req.ip || req.socket.remoteAddress;
        if (!ip) throw new ServiceUnavailableException('Unable to identify the client address.');
        const mapped = ip.toLowerCase().startsWith('::ffff:') ? ip.slice(7) : '';
        return ipKeyGenerator(isIP(mapped) === 4 ? mapped : ip);
      },
      handler: (_req, res) => {
        this.logger.warn(`${policy.name} rate limit exceeded.`);
        const retryAfterSeconds = Number(res.getHeader('Retry-After'));
        const message = 'Too many attempts. Please try again after the rate-limit window resets.';
        res.status(429).json({ success: false, message, error: message, retryAfterSeconds });
      },
    });
  }
}