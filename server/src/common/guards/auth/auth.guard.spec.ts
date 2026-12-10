import { UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { AuthService } from '../../../auth/auth.service.js';
import { AuthGuard } from './auth.guard.js';
import type { AuthenticatedRequest } from './auth.guard.js';

describe('AuthGuard', () => {
  const requireUser = vi.fn<AuthService['requireUser']>();
  const getAllAndOverride = vi.fn();
  let guard: AuthGuard;

  beforeEach(async () => {
    requireUser.mockReset();
    getAllAndOverride.mockReset();
    const module = await Test.createTestingModule({
      providers: [AuthGuard, AuthService],
    })
      .overrideProvider(AuthService)
      .useValue({ requireUser })
      .overrideProvider(Reflector)
      .useValue({ getAllAndOverride })
      .compile();
    guard = module.get(AuthGuard);
  });

  it('attaches the authenticated user and allows the request', async () => {
    const req: Partial<AuthenticatedRequest> = {};
    const user = { id: 1, username: 'alice', email: 'alice@example.com', role_id: 1, role: 'user' as const };
    requireUser.mockResolvedValue(user);

    await expect(guard.canActivate(new ExecutionContextHost([req]))).resolves.toBe(true);
    expect(requireUser).toHaveBeenCalledWith(req);
    expect(req.user).toEqual(user);
  });

  it('rejects an unauthenticated request without attaching a user', async () => {
    const req: Partial<AuthenticatedRequest> = {};
    requireUser.mockRejectedValue(new UnauthorizedException('Please sign in.'));

    await expect(guard.canActivate(new ExecutionContextHost([req])))
      .rejects.toThrow(UnauthorizedException);
    expect(req.user).toBeUndefined();
  });

  it('uses the admin session for admin-only role metadata', async () => {
    const req: Partial<AuthenticatedRequest> = {};
    const user = { id: 1, public_id: 'id', username: 'admin', email: 'admin@example.com', role_id: 1, role: 'admin' as const };
    getAllAndOverride.mockReturnValue(['admin', 'superadmin']);
    requireUser.mockResolvedValue(user);
    await expect(guard.canActivate(new ExecutionContextHost([req]))).resolves.toBe(true);
    expect(requireUser).toHaveBeenCalledWith(req, 'admin');
  });
});
