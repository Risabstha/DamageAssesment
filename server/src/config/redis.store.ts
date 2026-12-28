import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { createClient } from 'redis';
import { REDIS_CONFIG } from './redis.config.js';
import type { RedisConfig } from './redis.config.js';
import type { RoleName } from '../database/entities/role.entity.js';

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

export interface AuthSessionCacheEntry {
  user_id: number;
  public_id: string;
  username: string;
  email: string;
  role_id: number;
  role: RoleName;
}

const setAuthSessionScript = `
  redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
  redis.call('SADD', KEYS[2], ARGV[3])
  local ttl = redis.call('TTL', KEYS[2])
  if ttl < tonumber(ARGV[2]) then redis.call('EXPIRE', KEYS[2], ARGV[2]) end
  return 1
`;

const deleteAuthSessionScript = `
  local value = redis.call('GET', KEYS[1])
  if value then
    local ok, session = pcall(cjson.decode, value)
    if ok and session.user_id then
      redis.call('SREM', ARGV[1] .. session.user_id, ARGV[2])
    end
  end
  return redis.call('DEL', KEYS[1])
`;

const invalidateAuthSessionsForUserScript = `
  local tokens = redis.call('SMEMBERS', KEYS[1])
  for _, token in ipairs(tokens) do
    redis.call('DEL', ARGV[1] .. token)
  end
  redis.call('DEL', KEYS[1])
  return #tokens
`;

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
    this.client = createClient({                        //* redis client instance for connecting to Redis server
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

  //? Get the cached authentication session by token hash. Returns null if not found or invalid.
  async getAuthSession(tokenHash: string): Promise<AuthSessionCacheEntry | null> {
    return this.authSessionStorage(async () => {
      const value = await this.client.get(this.authSessionKey(tokenHash));      //* (redis client instance defined above) reads the cached session from Redis using a key
      if (value === null) return null;
      const session: unknown = JSON.parse(value);               //* parses the JSON string retrieved from Redis into a JavaScript object
      if (
        !session || typeof session !== 'object' ||
        !('user_id' in session) || typeof session.user_id !== 'number' || !Number.isInteger(session.user_id) ||
        !('public_id' in session) || typeof session.public_id !== 'string' ||
        !('username' in session) || typeof session.username !== 'string' ||
        !('email' in session) || typeof session.email !== 'string' ||
        !('role_id' in session) || typeof session.role_id !== 'number' || !Number.isInteger(session.role_id) ||
        !('role' in session) || (session.role !== 'user' && session.role !== 'admin' && session.role !== 'superadmin')
      ) {
        throw new Error('Invalid cached authentication session.');
      }
      return {
        user_id: session.user_id,
        public_id: session.public_id,
        username: session.username,
        email: session.email,
        role_id: session.role_id,
        role: session.role,
      };
    });
  }

  //? Cache the authentication session for a specific token hash.
  async setAuthSession(
    tokenHash: string,
    session: AuthSessionCacheEntry,
    ttlSeconds: number,
  ): Promise<void> {
    if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) {
      throw new Error('Authentication session cache TTL must be a positive integer.');
    }
    await this.authSessionStorage(async () => {
      const result = await this.client.eval(setAuthSessionScript, {
        keys: [this.authSessionKey(tokenHash), this.authUserSessionsKey(session.user_id)],
        arguments: [JSON.stringify(session), String(ttlSeconds), tokenHash],
      });
      if (result !== 1) throw new Error('Unexpected authentication session cache result.');
    });
  }

  //? Delete the cached authentication session for a specific token hash. (incase of logout)
  async deleteAuthSession(tokenHash: string): Promise<void> {
    await this.authSessionStorage(async () => {
      const result = await this.client.eval(deleteAuthSessionScript, {
        keys: [this.authSessionKey(tokenHash)],
        arguments: [`${this.authUserSessionsPrefix()}:`, tokenHash],
      });
      if (typeof result !== 'number' || result < 0) {
        throw new Error('Unexpected authentication session invalidation result.');
      }
    });
  }

  //? Invalidate all cached authentication sessions for a specific user. (called after password changes/resets and profile, role, verification updates)
  async invalidateAuthSessionsForUser(userId: number): Promise<void> {
    if (!Number.isInteger(userId) || userId < 1) {
      throw new Error('Authentication session user ID must be a positive integer.');
    }
    await this.authSessionStorage(async () => {
      const result = await this.client.eval(invalidateAuthSessionsForUserScript, {
        keys: [this.authUserSessionsKey(userId)],
        arguments: [`${this.authSessionPrefix()}:`],
      });
      if (typeof result !== 'number' || result < 0) {
        throw new Error('Unexpected authentication session invalidation result.');
      }
    });
  }

  async getStationConfigurations(): Promise<string | null> {
    return this.stationStorage(() => this.client.get('hydrology:stations'));
  }

  async setStationConfigurations(snapshot: string, ttlSeconds: number): Promise<void> {
    await this.stationStorage(() => this.client.set(
      'hydrology:stations',
      snapshot,
      { EX: ttlSeconds },
    ));
  }

  async invalidateStationConfigurations(): Promise<void> {
    await this.stationStorage(() => this.client.del('hydrology:stations'));
  }

  private authSessionPrefix() {
    return 'damage_assessment:auth_session';
  }

  private authSessionKey(tokenHash: string) {
    return `${this.authSessionPrefix()}:${tokenHash}`;
  }

  private authUserSessionsPrefix() {
    return 'damage_assessment:auth_user_sessions';
  }

  private authUserSessionsKey(userId: number) {
    return `${this.authUserSessionsPrefix()}:${userId}`;
  }

  private async authSessionStorage<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      this.logger.error('Authentication session Redis operation failed.');
      throw new ServiceUnavailableException('Authentication session storage is unavailable. Please try again.');
    }
  }

  private async stationStorage<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      this.logger.error('Hydrology station Redis operation failed.');
      throw new ServiceUnavailableException('Hydrology station cache is unavailable.');
    }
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
