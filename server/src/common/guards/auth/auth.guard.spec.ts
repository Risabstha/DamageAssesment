import { UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Test } from '@nestjs/testing';
import { AuthService } from '../../auth.service.js';
import { AuthGuard } from './auth.guard.js';
import type { AuthenticatedRequest } from './auth.guard.js';

describe('AuthGuard', () => {
  const requireUser = vi.fn<AuthService['requireUser']>();
  let guard: AuthGuard;

  beforeEach(async () => {
    requireUser.mockReset();
    const module = await Test.createTestingModule({
      providers: [AuthGuard, AuthService],
    })
      .overrideProvider(AuthService)
      .useValue({ requireUser })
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
});
