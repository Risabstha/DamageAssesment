import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { UserController } from './user.controller.js';
import { UserService } from './user.service.js';

describe('UserController', () => {
  let app: INestApplication;
  let user: AuthenticatedRequest['user'] | undefined;
  const service = {
    updateProfile: vi.fn(), updatePassword: vi.fn(), list: vi.fn().mockResolvedValue({ users: [], total: 0 }),
    byEmail: vi.fn(), update: vi.fn(), verify: vi.fn(), deleteMany: vi.fn(),
  };
  const id = 'fa4bfddd-df31-4b52-aab3-bc3800952d4d';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UserController],
      providers: [RolesGuard, { provide: UserService, useValue: service }],
    }).overrideGuard(AuthGuard).useValue({
      canActivate(context: ExecutionContext) {
        if (!user) throw new UnauthorizedException();
        context.switchToHttp().getRequest<AuthenticatedRequest>().user = user;
        return true;
      },
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  beforeEach(() => {
    vi.clearAllMocks();
    user = { id: 1, public_id: id, username: 'testuser', email: 'test@example.com', role_id: 1, role: 'user' };
  });

  it('requires authentication and limits admin and superadmin routes by role', async () => {
    user = undefined;
    await request(app.getHttpServer()).get('/api/user/list/1/10').expect(401);
    user = { id: 1, public_id: id, username: 'testuser', email: 'test@example.com', role_id: 1, role: 'user' };
    await request(app.getHttpServer()).get('/api/user/list/1/10').expect(403);
    await request(app.getHttpServer()).get('/api/user/email').query({ email: 'test@example.com' }).expect(403);
    user.role = 'admin';
    await request(app.getHttpServer()).get('/api/user/list/1/10').expect(200);
    expect(service.list).toHaveBeenCalledWith('admin', { page: 1, limit: 10 });
    await request(app.getHttpServer()).put(`/api/user/${id}/verify`).expect(403);
    await request(app.getHttpServer()).delete(`/api/user/${id}`).expect(403);
    await request(app.getHttpServer()).delete('/api/user/bulk').send({ ids: [id] }).expect(403);
    user.role = 'superadmin';
    await request(app.getHttpServer()).put(`/api/user/${id}/verify`).expect(200);
  });

  it('validates bulk user IDs before deleting', async () => {
    user!.role = 'superadmin';
    const second = 'b7d419ba-e5a7-4e27-a055-fbf45631d2b8';
    for (const body of [{}, { ids: [] }, { ids: ['bad'] }, { ids: [id, id.toUpperCase()] }]) {
      await request(app.getHttpServer()).delete('/api/user/bulk').send(body).expect(400);
    }
    expect(service.deleteMany).not.toHaveBeenCalled();
    await request(app.getHttpServer()).delete('/api/user/bulk').send({ ids: [id.toUpperCase(), second] }).expect(200);
    expect(service.deleteMany).toHaveBeenCalledWith([id, second]);
  });

  it('validates and normalizes self-service and administrator inputs', async () => {
    await request(app.getHttpServer()).put('/api/user/update-profile').send({ username: '  Jane Doe  ' }).expect(200);
    expect(service.updateProfile).toHaveBeenCalledWith(id, { username: 'Jane Doe' });
    await request(app.getHttpServer()).put('/api/user/update-profile').send({ username: 'ab', role: 'admin' }).expect(400);
    await request(app.getHttpServer()).put('/api/user/update-password')
      .send({ currentPassword: 'OldPass1', newPassword: 'NewPass1', confirmPassword: 'wrong' }).expect(400);
    user!.role = 'superadmin';
    await request(app.getHttpServer()).put(`/api/user/${id}`).send({ role: 'owner' }).expect(400);
    await request(app.getHttpServer()).put(`/api/user/${id}`).send({ email_verified: true }).expect(400);
    await request(app.getHttpServer()).put('/api/user/not-a-uuid').send({ role: 'admin' }).expect(400);
    await request(app.getHttpServer()).get('/api/user/role/owner/1/10').expect(400);
    await request(app.getHttpServer()).get('/api/user/email').query({ email: '  USER@Example.com ' }).expect(200);
    expect(service.byEmail).toHaveBeenCalledWith('user@example.com', 'superadmin');
  });

  it('rejects invalid pagination on all user list routes', async () => {
    user!.role = 'admin';
    for (const route of ['/api/user/list', '/api/user/role/user', '/api/user/verified', '/api/user/unverified']) {
      for (const pagination of ['0/10', '1/0', '1/101', '1/1.5', '9007199254740991/100']) {
        await request(app.getHttpServer()).get(`${route}/${pagination}`).expect(400);
      }
    }
    expect(service.list).not.toHaveBeenCalled();
  });

  it('clears the session cookie after a successful password update', async () => {
    const response = await request(app.getHttpServer()).put('/api/user/update-password')
      .send({ currentPassword: 'OldPass1', newPassword: 'NewPass1', confirmPassword: 'NewPass1' }).expect(200);
    expect(service.updatePassword).toHaveBeenCalledWith(id, { currentPassword: 'OldPass1', newPassword: 'NewPass1' });
    expect(response.headers['set-cookie'][0]).toContain('damage_assessment_session=;');
  });
});
