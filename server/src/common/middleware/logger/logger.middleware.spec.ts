import { BadRequestException, Controller, Get, InternalServerErrorException, Logger, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json } from 'express';
import type { Request, Response } from 'express';
import { EventEmitter } from 'node:events';
import request from 'supertest';
import { LoggerMiddleware } from './logger.middleware.js';

@Controller('logger-test')
class TestController {
  @Get(':id')
  success() { return { success: true }; }

  @Post('warning')
  warning() { throw new BadRequestException('Invalid input.'); }

  @Post('error')
  error() { throw new InternalServerErrorException('Operation failed.'); }
}

describe('LoggerMiddleware', () => {
  let app: INestApplication;
  const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TestController], providers: [LoggerMiddleware],
    }).compile();
    app = module.createNestApplication();
    const middleware = app.get(LoggerMiddleware);
    app.use(middleware.use.bind(middleware));
    app.use(json());
    await app.init();
  });

  beforeEach(() => { log.mockClear(); warn.mockClear(); error.mockClear(); });
  afterAll(async () => { await app.close(); vi.restoreAllMocks(); });

  it.each([
    ['warning', 400, warn],
    ['error', 500, error],
  ])('logs %s responses once at the matching level', async (path, status, spy) => {
    await request(app.getHttpServer()).post(`/logger-test/${path}`).send({}).expect(status);
    expect(spy).toHaveBeenCalledOnce();
    expect(JSON.parse(spy.mock.calls[0][0])).toMatchObject({
      method: 'POST', route: `/logger-test/${path}`, statusCode: status, outcome: path,
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('logs success and duration without exposing query strings, parameters, headers or bodies', async () => {
    await request(app.getHttpServer()).get('/logger-test/private-id?token=private-token')
      .set('Cookie', 'session=private-cookie').set('Authorization', 'Bearer private-header').expect(200);
    expect(log).toHaveBeenCalledOnce();
    const message: string = log.mock.calls[0][0];
    expect(JSON.parse(message)).toMatchObject({
      method: 'GET', route: '/logger-test/:id', statusCode: 200, outcome: 'success',
      durationMs: expect.any(Number),
    });
    expect(message).not.toContain('private');
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('logs parser failures and unmatched routes without their raw URLs or payloads', async () => {
    await request(app.getHttpServer()).post('/logger-test/warning?token=private-token')
      .set('Content-Type', 'application/json').send('{"password":"private-password"').expect(400);
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.parse(warn.mock.calls[0][0])).toMatchObject({ route: '[unmatched]', statusCode: 400 });
    expect(warn.mock.calls[0][0]).not.toContain('private');
    warn.mockClear();
    await request(app.getHttpServer()).get('/missing/private-token').expect(404);
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.parse(warn.mock.calls[0][0])).toMatchObject({ route: '[unmatched]', statusCode: 404 });
  });

  it('warns once for an interrupted response instead of reporting success', () => {
    const response = Object.assign(new EventEmitter(), { statusCode: 200, writableFinished: false });
    const next = vi.fn();
    // The event-only fixture exercises the connection-close lifecycle without opening a socket.
    app.get(LoggerMiddleware).use({ method: 'GET' } as Request, response as Response, next);
    expect(next).toHaveBeenCalledOnce();
    response.emit('close');
    response.emit('finish');
    expect(warn).toHaveBeenCalledOnce();
    expect(log).not.toHaveBeenCalled();
    expect(JSON.parse(warn.mock.calls[0][0])).toMatchObject({ outcome: 'aborted', statusCode: null });
  });
});
