import { Controller, Get, Module, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { allowedOrigins } from './cors.config.js';

@Controller('test')
class TestController {
  @Get()
  get() { return { ok: true }; }

  @Post()
  post() { return { ok: true }; }
}

@Module({ controllers: [TestController] })
class TestModule {}

describe('CORS', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [TestModule] }).compile();
    app = module.createNestApplication();
    app.enableCors({
      origin: allowedOrigins('http://localhost:5173, https://example.com/'),
      credentials: true,
    });
    await app.init();
  });

  afterAll(async () => { await app.close(); });

  it('allows configured origins and credentials for regular and preflight requests', async () => {
    const response = await request(app.getHttpServer()).get('/test').set('Origin', 'http://localhost:5173').expect(200);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    const preflight = await request(app.getHttpServer()).options('/test')
      .set('Origin', 'https://example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-watershed-client')
      .expect(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://example.com');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
    expect(preflight.headers['access-control-allow-headers']).toContain('x-watershed-client');
  });

  it('does not grant access to other origins and keeps requests without Origin working', async () => {
    const denied = await request(app.getHttpServer()).get('/test').set('Origin', 'https://evil.example').expect(200);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    const preflight = await request(app.getHttpServer()).options('/test')
      .set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    const noOrigin = await request(app.getHttpServer()).get('/test').expect(200);
    expect(noOrigin.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('does not allow all origins when configuration is absent or invalid', () => {
    expect(allowedOrigins(undefined)).toEqual([]);
    expect(allowedOrigins('   ')).toEqual([]);
    for (const value of ['*', 'null', 'https://example.com/path', 'https://user:pass@example.com', 'https://example.com,']) {
      expect(() => allowedOrigins(value)).toThrow('ALLOWED_ORIGINS');
    }
  });
});
