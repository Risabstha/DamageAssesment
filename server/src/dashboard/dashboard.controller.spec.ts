import { UnauthorizedException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthService } from '../auth/auth.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

describe('dashboard counts endpoint', () => {
  let app: INestApplication;
  const counts = vi.fn();
  const requireUser = vi.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        AuthGuard, RolesGuard,
        { provide: AuthService, useValue: { requireUser } },
        { provide: DashboardService, useValue: { counts } },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    counts.mockReset();
    requireUser.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(['admin', 'superadmin'])('returns counts to %s', async role => {
    requireUser.mockResolvedValue({ role });
    counts.mockResolvedValue({ user: 2, detection_results: 3, roles: 3 });
    await request(app.getHttpServer()).get('/api/admin/dashboard/counts')
      .expect(200).expect({ user: 2, detection_results: 3, roles: 3 });
    expect(requireUser).toHaveBeenCalledWith(expect.anything(), 'admin');
    expect(counts).toHaveBeenCalledWith(role);
  });

  it('rejects unauthenticated requests', async () => {
    requireUser.mockRejectedValue(new UnauthorizedException('Please sign in.'));
    await request(app.getHttpServer()).get('/api/admin/dashboard/counts').expect(401);
    expect(counts).not.toHaveBeenCalled();
  });

  it('rejects users without an admin role', async () => {
    requireUser.mockResolvedValue({ role: 'user' });
    await request(app.getHttpServer()).get('/api/admin/dashboard/counts').expect(403);
    expect(counts).not.toHaveBeenCalled();
  });
});
