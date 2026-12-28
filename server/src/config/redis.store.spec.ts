import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { RedisStore } from './redis.store.js';

describe('Redis authentication sessions and station configurations', () => {
  let store: RedisStore;
  const errorLog = vi.fn();
  beforeEach(() => {
    errorLog.mockClear();
    store = new RedisStore({
      redis: { host: '127.0.0.1', port: 6379 },
      email: { service: 'test', user: 'test', password: 'test' },
    });
    vi.spyOn(Logger.prototype, 'error').mockImplementation(errorLog);
  });
  afterEach(() => vi.restoreAllMocks());

  it('reports Redis outages explicitly', async () => {
    vi.spyOn(store.client, 'get').mockRejectedValue(new Error('Offline'));
    await expect(store.getAuthSession('hashed-token')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(errorLog).toHaveBeenCalled();
  });

  it('caches validated sessions with an expiry and user index', async () => {
    const evalCommand = vi.spyOn(store.client, 'eval').mockResolvedValue(1);
    const session = {
      user_id: 42,
      public_id: 'public-id',
      username: 'Name',
      email: 'name@example.com',
      role_id: 1,
      role: 'user' as const,
    };
    await store.setAuthSession('hashed-token', session, 600);
    expect(evalCommand).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('SADD'"),
      {
        keys: [
          'damage_assessment:auth_session:hashed-token',
          'damage_assessment:auth_user_sessions:42',
        ],
        arguments: [JSON.stringify(session), '600', 'hashed-token'],
      },
    );

    vi.spyOn(store.client, 'get').mockResolvedValueOnce(JSON.stringify(session));
    expect(await store.getAuthSession('hashed-token')).toEqual(session);
  });

  it('invalidates an individual session or every session for a user', async () => {
    const evalCommand = vi.spyOn(store.client, 'eval').mockResolvedValue(1);
    await store.deleteAuthSession('hashed-token');
    expect(evalCommand).toHaveBeenLastCalledWith(
      expect.stringContaining("redis.call('SREM'"),
      {
        keys: ['damage_assessment:auth_session:hashed-token'],
        arguments: ['damage_assessment:auth_user_sessions:', 'hashed-token'],
      },
    );

    await store.invalidateAuthSessionsForUser(42);
    expect(evalCommand).toHaveBeenLastCalledWith(
      expect.stringContaining("redis.call('SMEMBERS'"),
      {
        keys: ['damage_assessment:auth_user_sessions:42'],
        arguments: ['damage_assessment:auth_session:'],
      },
    );
  });

  it('rejects invalid authentication session cache data', async () => {
    vi.spyOn(store.client, 'get').mockResolvedValue('{"id":"invalid"}');
    await expect(store.getAuthSession('hashed-token')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(errorLog).toHaveBeenCalledWith('Authentication session Redis operation failed.');
  });

  it('stores and reads complete station configurations under the configured TTL', async () => {
    const set = vi.spyOn(store.client, 'set').mockResolvedValue('OK');
    const get = vi.spyOn(store.client, 'get').mockResolvedValue('[{"station_id":5047}]');
    const snapshot = '[{"station_id":5047}]';
    await store.setStationConfigurations(snapshot, 7200);
    expect(set).toHaveBeenCalledWith(
      'hydrology:stations',
      snapshot,
      { EX: 7200 },
    );
    expect(await store.getStationConfigurations()).toBe(snapshot);
    expect(get).toHaveBeenCalledWith('hydrology:stations');
    const del = vi.spyOn(store.client, 'del').mockResolvedValue(1);
    await store.invalidateStationConfigurations();
    expect(del).toHaveBeenCalledWith('hydrology:stations');
  });

  it('reports station cache outages explicitly', async () => {
    vi.spyOn(store.client, 'set').mockRejectedValue(new Error('Offline'));
    await expect(store.setStationConfigurations('[]', 7200)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(errorLog).toHaveBeenCalledWith('Hydrology station Redis operation failed.');
  });
});
