import { Test } from '@nestjs/testing';
import express from 'express';
import request from 'supertest';
import { AuthRepository } from './auth.repository.js';
import { SessionService } from './session.service.js';

describe('session cookie configuration', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    { sameSite: undefined, expected: 'Strict', environment: 'test', secure: false },
    { sameSite: 'lax', expected: 'Lax', environment: 'test', secure: false },
    { sameSite: 'none', expected: 'None', environment: 'production', secure: true },
  ])('sets SameSite=$expected on the session cookie', async ({ sameSite, expected, environment, secure }) => {
    vi.stubEnv('COOKIE_SAME_SITE', sameSite);
    vi.stubEnv('NODE_ENV', environment);
    const module = await Test.createTestingModule({
      providers: [SessionService, { provide: AuthRepository, useValue: { createSession: vi.fn().mockResolvedValue(undefined) } }],
    }).compile();
    try {
      const service = module.get(SessionService);
      const app = express();
      app.get('/session', async (_req, res) => {
        await service.createSession(1, res, 'hash');
        res.end();
      });
      const response = await request(app).get('/session').expect(200);
      const cookies: unknown = response.headers['set-cookie'];
      if (!Array.isArray(cookies) || typeof cookies[0] !== 'string') throw new Error('Missing session cookie.');
      expect(cookies[0]).toContain(`; SameSite=${expected}`);
      expect(cookies[0]).toContain('; HttpOnly');
      expect(cookies[0].includes('; Secure')).toBe(secure);
    } finally { await module.close(); }
  });

  it('rejects invalid SameSite values during initialization', async () => {
    vi.stubEnv('COOKIE_SAME_SITE', 'invalid');
    await expect(Test.createTestingModule({
      providers: [SessionService, { provide: AuthRepository, useValue: {} }],
    }).compile()).rejects.toThrow('COOKIE_SAME_SITE must be strict, lax, or none.');
  });

  it('sets the admin cookie with the same security settings', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const module = await Test.createTestingModule({
      providers: [SessionService, { provide: AuthRepository, useValue: { createSession: vi.fn().mockResolvedValue('admin') } }],
    }).compile();
    try {
      const service = module.get(SessionService);
      const app = express();
      app.get('/session', async (_req, res) => {
        await service.createSession(1, res, 'hash', true);
        res.end();
      });
      const response = await request(app).get('/session').expect(200);
      const cookies: unknown = response.headers['set-cookie'];
      if (!Array.isArray(cookies) || typeof cookies[0] !== 'string') throw new Error('Missing session cookie.');
      expect(cookies[0]).toMatch(/^damage_assessment_session_admin=/);
      expect(cookies[0]).toContain('; HttpOnly');
      expect(cookies[0]).toContain('; Secure');
      expect(cookies[0]).toContain('; SameSite=Strict');
    } finally { await module.close(); }
  });
});
