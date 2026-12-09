import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { createClient } from 'redis';
import { REDIS_CONFIG } from './redis.config.js';
import type { RedisConfig } from './redis.config.js';

export interface ResetChallenge {
  otpHash: string;
  publicId: string;
  passwordFingerprint: string;
  attempts: number;
}

export interface ResetGrant {
  publicId: string;
  passwordFingerprint: string;
  tokenHash: string;
}

/* Redis connection is established using the createClient method from the 'redis' package. 
  and for docker docker-compose setups.
*/
const issueScript = `
  if redis.call('EXISTS', KEYS[1], KEYS[2]) > 0 then return 0 end
  redis.call('SET', KEYS[1], ARGV[1], 'EX', 150)
  return 1
`;

const verifyScript = `
  local value = redis.call('GET', KEYS[1])
  if not value then return {0, 0} end
  local ttl = redis.call('PTTL', KEYS[1])
  if ttl < 0 then return redis.error_reply('Reset OTP must expire') end
  local challenge = cjson.decode(value)
  local remaining = math.max(1, math.ceil(ttl / 1000))
  if challenge.attempts >= 5 then return {2, remaining} end
  if challenge.otpHash == ARGV[1] and challenge.publicId ~= '' then
    local grant = cjson.encode({
      publicId = challenge.publicId,
      passwordFingerprint = challenge.passwordFingerprint,
      tokenHash = ARGV[2]
    })
    redis.call('SET', KEYS[2], grant, 'EX', 300)
    redis.call('DEL', KEYS[1])
    return {1, 0}
  end
  challenge.attempts = challenge.attempts + 1
  redis.call('SET', KEYS[1], cjson.encode(challenge), 'KEEPTTL')
  if challenge.attempts >= 5 then return {2, remaining} end
  return {0, 0}
`;

const consumeScript = `
  local value = redis.call('GET', KEYS[1])
  if not value then return nil end
  local grant = cjson.decode(value)
  if grant.tokenHash ~= ARGV[1] then return nil end
  redis.call('DEL', KEYS[1])
  return value
`;

const cancelScript = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  end
  return 0
`;

@Injectable()
export class RedisStore implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisStore.name);
  readonly client: ReturnType<typeof createClient>;

  constructor(@Inject(REDIS_CONFIG) config: RedisConfig) {
    this.client = createClient({
      socket: {
        host: config.redis.host, port: config.redis.port,
        connectTimeout: 5000, reconnectStrategy: false,
      },
      password: config.redis.password,
      disableOfflineQueue: true,
    });
    this.client.on('error', () => this.logger.error('Redis connection failed.'));
  }

  async onModuleInit(): Promise<void> {
    await this.storage(() => this.client.connect());
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.isOpen) await this.client.close();
  }

  //? If a reset challenge (reset-otp) is issued, it will be stored in Redis with a limited number of attempts.
  //? This checks for an active OTP or reset authorization. If either exists, issue() returns false, so requestOTP does not send another email.
  async issue(emailKey: string, challenge: ResetChallenge): Promise<boolean> {
    const result = await this.evaluate(issueScript, this.keys(emailKey), [JSON.stringify(challenge)]);
    if (result !== 0 && result !== 1) throw new Error('Unexpected reset reservation result.');
    return result === 1;
  }

  async cancel(emailKey: string, challenge: ResetChallenge): Promise<void> {
    await this.evaluate(cancelScript, [this.keys(emailKey)[0]], [JSON.stringify(challenge)]);
  }

  async verify(emailKey: string, otpHash: string, tokenHash: string): Promise<{ status: number; retryAfterSeconds: number }> {
    const result = await this.evaluate(verifyScript, this.keys(emailKey), [otpHash, tokenHash]);
    if (
      !Array.isArray(result) || result.length !== 2 ||
      (result[0] !== 0 && result[0] !== 1 && result[0] !== 2) ||
      typeof result[1] !== 'number' || result[1] < 0 ||
      (result[0] === 2 && result[1] < 1)
    ) {
      throw new Error('Unexpected OTP verification result.');
    }
    return { status: result[0], retryAfterSeconds: result[1] };
  }

  async consume(emailKey: string, tokenHash: string): Promise<ResetGrant | null> {
    const result = await this.evaluate(consumeScript, [this.keys(emailKey)[1]], [tokenHash]);
    if (result === null) return null;
    if (typeof result !== 'string') throw new Error('Unexpected reset grant result.');
    const grant: unknown = JSON.parse(result);
    if (
      !grant || typeof grant !== 'object' ||
      !('publicId' in grant) || typeof grant.publicId !== 'string' ||
      !('passwordFingerprint' in grant) || typeof grant.passwordFingerprint !== 'string' ||
      !('tokenHash' in grant) || typeof grant.tokenHash !== 'string'
    ) {
      throw new Error('Invalid reset grant data.');
    }
    return {
      publicId: grant.publicId, passwordFingerprint: grant.passwordFingerprint, tokenHash: grant.tokenHash,
    };
  }

  private keys(emailKey: string): [string, string] {
    const prefix = `damage_assessment:password_reset:{${emailKey}}`;
    return [`${prefix}:otp`, `${prefix}:grant`];
  }

  private async evaluate(script: string, keys: string[], args: string[]): Promise<unknown> {
    return this.storage(() => this.client.eval(script, { keys, arguments: args }));
  }

  private async storage<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      this.logger.error('Password reset Redis operation failed.');
      throw new ServiceUnavailableException('Password reset storage is unavailable. Please try again.');
    }
  }
}
