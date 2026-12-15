import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type {
  IncrementResponse,
  RateLimitRequestHandler,
  Store,
} from 'express-rate-limit';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { AUTH_CONFIG } from '../../config/auth.config.js';
import type { AuthConfig } from '../../config/auth.config.js';
import { normalizeEmail } from '../../auth/auth.validation.js';
import { RedisStore } from '../../config/redis.store.js';

interface IpPolicy {
  name: string;
  windowMs: number; //*  rate-limit window duration in milliseconds
  limit: number;
  skipSuccessfulRequests: boolean;
}


/*
 ? Account based Rate limiting  ( login , update password , email verification , forget password, etc)
    * These are called in service layer to enforce account-based rate limiting

 ? Ip based Rate limiting
    * These are called in middleware layer to enforce IP-based rate limiting
 */

//? Rate limit for user login attempts based on IP address
//? Failed attempts counter only reset after 10 minutes not even after sucessfull login
//? Sucessfull login doesn't count towards the rate limit
export const userLoginRateLimiter: IpPolicy = {
  name: 'user-login',
  windowMs: 300_000, //* 5 minutes
  limit: 20,
  skipSuccessfulRequests: true, //* Sucessfull login doesn't count towards the rate limit
};

export const adminLoginRateLimiter: IpPolicy = {
  name: 'admin-login',
  windowMs: 300_000, //* 5 minutes
  limit: 20,
  skipSuccessfulRequests: true, //* Sucessfull login doesn't count towards the rate limit
};

export const accountLoginAttemptLimit = 5;

//? Rate limit for user registration attempts based on IP address
//? Registration attempt counter only reset after 10 minutes not even after sucessfull login
//? Sucesfull registration counts towards the rate limit for user registration attempts
export const userRegisterRateLimiter: IpPolicy = {
  name: 'user-register',
  windowMs: 300_000, //* 5 minutes
  limit: 30,
  skipSuccessfulRequests: false,
};

//? Rate limit for user forget password attempts based on IP address
//? Failed attempts counter only reset after 30 minutes not even after successful password reset
//? Successful password reset count towards the rate limit
export const userForgetPasswordRateLimiter: IpPolicy = {
  name: 'user-forget-password',
  windowMs: 1_800_000, //* 30 minutes
  limit: 40,
  skipSuccessfulRequests: false, //* Successful password reset count towards the rate limit
};

//? Rate limit for user email verification attempts based on IP address
//? Failed attempts counter only reset after 30 minutes not even after successful verification
//? Successful verification counts towards the rate limit
export const userVerifyEmailRateLimiter: IpPolicy = {
  name: 'user-verify-email',
  windowMs: 1_200_000, //* 20 minutes
  limit: 40,
  skipSuccessfulRequests: false,
};

//? Rate limit for user resend verification attempts based on IP address
//? Failed attempts counter only reset after 30 minutes not even after successful resend
//? Successful resend counts towards the rate limit
export const userResendVerificationRateLimiter: IpPolicy = {
  name: 'user-resend-verification',
  windowMs: 1_200_000, //* 20 minutes
  limit: 40,
  skipSuccessfulRequests: false,
};

//? -------------------------------------------------------------------
//  Redis Lua scripts for rate limiting and lock management
//? -------------------------------------------------------------------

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

//? End is used to end if statements in Lua scripts
const incrementIpScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
  return {count, redis.call('PTTL', KEYS[1])}
`;

const verificationCooldownScript = `
  if redis.call('SET', KEYS[1], '1', 'PX', ARGV[1], 'NX') then
    return {0, 0}
  end
  return {1, redis.call('PTTL', KEYS[1])}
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

//? main Redis Lua script for recording requests and automatically locking an IP when it reaches the rate limit.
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

//? -------------------------------------------------------------------
//  Rate limit service for managing account and user action rate limits
//? -------------------------------------------------------------------

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);

  constructor(
    private readonly redis: RedisStore,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  //? Handles account-level rate limiting for login attempts
  readonly accountRateLimiter = {
    isAccountLocked: (email: string) =>
      //* checks if the account is locked
      this.checkLock(this.key('account-login', normalizeEmail(email))), //* calles key generation method for checking
    recordFailedAttempt: (email: string) =>
      //* If the account has a failed login attempt, record it and update the remaining attempts
      this.recordAction(
        this.key('account-login', normalizeEmail(email)),
        600_000,
        accountLoginAttemptLimit,
        'remainingAttempts',
      ),
    //! If the account is already locked, it does not delete the lock; the lock stays until its 10-minute expiry.
    //! If the account isn’t locked, clearFailedAttempts() deletes that streak ||| for example, a correct password after 3 wrong attempts resets the count to zero.
    clearFailedAttempts: async (email: string): Promise<LockStatus> =>
      //* Clears all failed login attempts for the account and returns the updated lock status
      this.lockStatus(
        await this.evaluate(
          clearFailuresScript,
          this.key('account-login', normalizeEmail(email)),
        ),
      ),
  };

    //? Handles account-level rate limiting for login attempts
  readonly adminAccountRateLimiter = {
    isAdminAccountLocked: (email: string) =>
      //* checks if the account is locked
      this.checkLock(this.key('admin-account-login', normalizeEmail(email))), //* calles key generation method for checking
    recordAdminFailedAttempt: (email: string) =>
      //* If the account has a failed login attempt, record it and update the remaining attempts
      this.recordAction(
        this.key('admin-account-login', normalizeEmail(email)),
        600_000,
        accountLoginAttemptLimit,
        'remainingAttempts',
      ),
    //! If the account is already locked, it does not delete the lock; the lock stays until its 10-minute expiry.
    //! If the account isn’t locked, clearFailedAttempts() deletes that streak ||| for example, a correct password after 3 wrong attempts resets the count to zero.
    clearAdminFailedAttempts: async (email: string): Promise<LockStatus> =>
      //* Clears all failed login attempts for the account and returns the updated lock status
      this.lockStatus(
        await this.evaluate(
          clearFailuresScript,
          this.key('admin-account-login', normalizeEmail(email)),
        ),
      ),
  };


  //? Handles user account action rate limiting for profile updates and password attempts
  //? profile lock : user can only update their profile a limited number of times within a specific time window
  //? password update (wrong current password) failure lock : user can only fail password attempts a limited number of times within a specific time window
  readonly userAccountActionRateLimiter = {
    isProfileUpdateLocked: (userId: number | string) =>
      this.checkLock(this.key('profile-update', String(userId))),
    recordProfileUpdateSuccess: (userId: number | string) =>
      this.recordAction(
        this.key('profile-update', String(userId)),
        10_800_000, //* duration : 3 hours in milliseconds
        10, //* max allowed profile updates within the duration
        'remainingUpdates',
      ),
    isPasswordFailureLocked: (userId: number | string) =>
      //* for wrong current password attempts
      this.checkLock(this.key('password-failure', String(userId))),
    recordPasswordFailure: (userId: number | string) =>
      this.recordAction(
        this.key('password-failure', String(userId)),
        900_000, //* duration : 15 minutes in milliseconds
        5, //* max allowed current password failures within the duration for password update attempts
        'remainingAttempts',
      ),
    //! Clears all failed current password attempts for the user. Does not affect the lock state.
    clearPasswordFailures: async (userId: number | string): Promise<void> => {
      await this.evaluate(
        "return redis.call('DEL', KEYS[1])",
        this.key('password-failure', String(userId)),
      );
    },
    isPasswordSuccessLocked: (userId: number | string) =>
      //* allow 4 sucessfull password changes a day (24hr)
      this.checkLock(this.key('password-success', String(userId))),
    recordPasswordSuccess: (userId: number | string) =>
      this.recordAction(
        this.key('password-success', String(userId)),
        86_400_000, //* duration : 24 hours in milliseconds
        4, //* max allowed password changes within the duration
        'remainingUpdates',
      ),
  };

  //? verification-email resend requests per normalized email address.
  readonly verificationResendRateLimiter = {
    record: (email: string) =>
      this.recordAction(
        this.key('verification-resend-email', normalizeEmail(email)),
        1_800_000, //* duration : 30 minutes in milliseconds
        6, //* max allowed verification email resend attempts within the duration
        'remainingAttempts',
      ),
    // enforces a 60-second wait between verification email requests for the same email address:
    reserveCooldown: async (email: string): Promise<LockStatus> =>
      this.lockStatus(await this.evaluate(
        verificationCooldownScript,
        this.key('verification-resend-cooldown', normalizeEmail(email)),
        ['60000'],
      )),
  };

  //? Generates a Redis key for rate-limiting based on category and identifier
  //? category - account-login, profile-update, password-failure, password-success, etc
  //? identifier - unique identifier for the user or IP address, e.g., email or userId
  key(category: string, identifier: string): string {
    const digest = createHmac('sha256', this.config.pepper)
      .update(`rate-limit:${category}:${identifier}`)
      .digest('hex');
    return `damage_assessment:rate_limit:${category}:${digest}`;
  }

  //? Increments the IP rate-limit counter for the given key and window duration
  async incrementIp(key: string, windowMs: number): Promise<IncrementResponse> {
    const result = await this.evaluate(incrementIpScript, key, [
      String(windowMs),
    ]);
    if (
      !Array.isArray(result) ||
      result.length !== 2 ||
      typeof result[0] !== 'number' ||
      result[0] < 1 ||
      typeof result[1] !== 'number' ||
      result[1] < 0
    ) {
      throw new Error('Invalid Redis IP rate-limit counter.');
    }
    return {
      totalHits: result[0],
      resetTime: new Date(Date.now() + result[1]),
    };
  }

  //? Decrements the IP rate-limit counter for the given key
  async decrementIp(key: string): Promise<void> {
    await this.evaluate(decrementIpScript, key);
  }

  //? Resets the IP rate-limit counter for the given key
  async resetIp(key: string): Promise<void> {
    await this.evaluate("return redis.call('DEL', KEYS[1])", key);
  }

  //? Checks the lock status for the given key
  private async checkLock(key: string): Promise<LockStatus> {
    return this.lockStatus(await this.evaluate(checkLockScript, key));
  }

  //? Records an action for the given key with a specified duration, limit, and label ( Creates redis entry if not exists )
  //? key - Redis key for the action
  //? durationMs - time window for the action in milliseconds
  //? limit - maximum allowed actions within the duration
  //? label - label for the remaining count (e.g., remainingAttempts, remainingUpdates)
  private async recordAction(
    key: string,
    durationMs: number,
    limit: number,
    label: 'remainingAttempts' | 'remainingUpdates',
  ): Promise<RecordResult> {
    const result = await this.evaluate(recordActionScript, key, [
      String(limit),
      String(durationMs),
    ]);
    if (
      !Array.isArray(result) ||
      result.length !== 3 ||
      typeof result[1] !== 'number' ||
      result[1] < 0
    ) {
      throw new Error('Invalid Redis account-action counter.');
    }
    const status = this.lockStatus([result[0], result[2]]);
    return {
      ...status,
      [label]: result[1],
      lockDuration: status.remainingTime,
    };
  }

  //? Converts the raw Redis lock status result into a structured LockStatus object
  //? It only reports lock state, It does not lock or unlock an account.
  private lockStatus(result: unknown): LockStatus {
    if (
      !Array.isArray(result) ||
      result.length !== 2 ||
      (result[0] !== 0 && result[0] !== 1) ||
      typeof result[1] !== 'number' ||
      result[1] < 0
    ) {
      throw new Error('Invalid Redis account lock state.');
    }
    if (result[0] === 0) return { locked: false, retryAfterSeconds: 0 };
    const retryAfterSeconds = Math.max(1, Math.ceil(result[1] / 1000));
    return {
      locked: true,
      retryAfterSeconds,
      remainingTime: Math.ceil(retryAfterSeconds / 60),
    };
  }

  //? evaluate() is a shared helper for running a Redis Lua script:
  //? Evaluates a Redis script with the given key and arguments, handling errors and returning the result.
  private async evaluate(
    script: string,
    key: string,
    args: string[] = [],
  ): Promise<unknown> {
    try {
      //! Run the Redis Lua script with the provided key and arguments.
      return await this.redis.client.eval(script, {
        keys: [key],
        arguments: args,
      });
    } catch {
      this.logger.error('Redis rate-limit operation failed.');
      throw new ServiceUnavailableException(
        'Rate limiting is unavailable. Please try again.',
      );
    }
  }
}

//? -------------------------------------------------------------------
//  RedisIpStore is a store implementation for IP-based rate limiting.
//? -------------------------------------------------------------------

class RedisIpStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;

  constructor(
    private readonly service: RateLimitService,
    private readonly policy: IpPolicy,
  ) {
    this.prefix = `damage_assessment:rate_limit:${policy.name}:`; //* used by express-rate-limit for internal duplicate count check.
  }

  //! The Redis key is actually created in increment() by calling this.service.key() with the policy name and the provided key.
  increment(key: string): Promise<IncrementResponse> {
    return this.service.incrementIp(
      //! increment(), decrement(), and resetKey() each call service.key(policy.name, key).
      //! That method builds a Redis key like: damage_assessment:rate_limit:<policy.name>:<hashed client key>
      this.service.key(this.policy.name, key),
      this.policy.windowMs,
    );
  }

  decrement(key: string): Promise<void> {
    return this.service.decrementIp(this.service.key(this.policy.name, key));
  }

  resetKey(key: string): Promise<void> {
    return this.service.resetIp(this.service.key(this.policy.name, key));
  }
}

//? -------------------------------------------------------------------
//  Rate limit middleware for applying rate limiting to authentication-related routes
//? RateLimitMiddleware are implemented on auth.module.ts
//? -------------------------------------------------------------------
@Injectable()
export class RateLimitMiddleware implements NestMiddleware {        //* This means your class must implement the NestJS middleware contract, specifically the use() method.
  private readonly logger = new Logger(RateLimitMiddleware.name);   //* Creates a NestJS logger. RateLimitMiddleware.name: Uses the class name as the logger context.
  readonly userLoginRateLimiter: RateLimitRequestHandler;
  readonly adminLoginRateLimiter: RateLimitRequestHandler;
  readonly userRegisterRateLimiter: RateLimitRequestHandler;
  readonly userForgetPasswordRateLimiter: RateLimitRequestHandler;  //* These properties hold five different rate-limiter middleware functions.
  readonly userVerifyEmailRateLimiter: RateLimitRequestHandler;
  readonly userResendVerificationRateLimiter: RateLimitRequestHandler;
  private readonly routeLimiters: Record<string, RateLimitRequestHandler>;

  constructor(service: RateLimitService) {
    //* NestJS injects an instance of RateLimitService into this constructor. NestJS handles its creation and dependency management.

    this.userLoginRateLimiter = this.createLimiter(       //* This calls your private createLimiter() method. It passes two arguments:
      service,                                            //* The injected Redis-related service.
      userLoginRateLimiter,                               //* The rate-limiting policy for user login.
    );
    this.adminLoginRateLimiter = this.createLimiter(
      service,
      adminLoginRateLimiter,
    );
    this.userRegisterRateLimiter = this.createLimiter(
      service,
      userRegisterRateLimiter,
    );                                                    //* The rate-limiting policy for user registration.
    this.userForgetPasswordRateLimiter = this.createLimiter(
      service,
      userForgetPasswordRateLimiter,
    );                                                    //* The rate-limiting policy for user forget password.
    this.userVerifyEmailRateLimiter = this.createLimiter(
      service,
      userVerifyEmailRateLimiter,
    );                                                    //* The rate-limiting policy for user email verification.
    this.userResendVerificationRateLimiter = this.createLimiter(
      service,
      userResendVerificationRateLimiter,
    );                                                    //* The rate-limiting policy for resending verification.

    this.routeLimiters = {
      '/api/auth/login': this.userLoginRateLimiter,
      '/api/auth/login/admin': this.adminLoginRateLimiter,
      '/api/auth/register': this.userRegisterRateLimiter,
      '/api/auth/verify-email': this.userVerifyEmailRateLimiter,
      '/api/auth/resend-verification': this.userResendVerificationRateLimiter,
      '/api/auth/forgetpassword': this.userForgetPasswordRateLimiter,
      '/api/auth/resendotp': this.userForgetPasswordRateLimiter,
      '/api/auth/verifyotp': this.userForgetPasswordRateLimiter,
      '/api/auth/resetpassword': this.userForgetPasswordRateLimiter,
    };
  }

  /*
  ! Whenever middleware is invoked for a request, this method is called to apply the appropriate rate limiter based on the request path.
  ? POST, PUT, and PATCH requests are registered in auth.module.ts.
   ? This middleware applies rate limiting to authentication-related routes.
   ? It uses different rate limiters for login, registration, email verification,
   ? resending verification, and forget password-related routes.

   ? Applying rate limiting to the authentication-related routes

   ? NestJS calls this method whenever a request passes through this middleware.

  *  Argument	  |   Purpose
  *  req	      |   Contains incoming request information
  *  res	      |   Used to send the HTTP response
  *  next	      |   Passes control to the next middleware or route handler
  */
  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const path = req.originalUrl
      .split('?')[0]
      .toLowerCase()
      .replace(/\/+$/, '');
    const limiter = this.routeLimiters[path];
    if (!limiter) return next();
    await limiter(req, res, next);
  }

  private createLimiter(
    service: RateLimitService,
    policy: IpPolicy,
  ): RateLimitRequestHandler {
    return rateLimit({
      windowMs: policy.windowMs,
      limit: policy.limit,
      skipSuccessfulRequests: policy.skipSuccessfulRequests,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      passOnStoreError: false,
      store: new RedisIpStore(service, policy),
      keyGenerator: (req) => {
        const ip = req.ip || req.socket.remoteAddress;
        if (!ip)
          throw new ServiceUnavailableException(
            'Unable to identify the client address.',
          );
        const mapped = ip.toLowerCase().startsWith('::ffff:')
          ? ip.slice(7)
          : '';
        return ipKeyGenerator(isIP(mapped) === 4 ? mapped : ip);
      },
      handler: (_req, res) => {
        this.logger.warn(`${policy.name} rate limit exceeded.`);
        const retryAfterSeconds = Number(res.getHeader('Retry-After'));
        const message =
          'Too many attempts. Please try again after the 5 minutes.';
        res
          .status(429)
          .json({ success: false, message, error: message, retryAfterSeconds });
      },
    });
  }
}
