import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../../auth.service.js';

export interface AuthenticatedRequest extends Request {
  user: Awaited<ReturnType<AuthService['requireUser']>>;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    req.user = await this.auth.requireUser(req);
    return true;
  }
}

/*
 * switchToHttp() accesses the HTTP request context. It doesn’t authenticate anything itself.
 * getRequest() gets the incoming Express request.
 * requireUser(req):
    - Reads the damage_assessment_session cookie.
    - Hashes its token with SHA-256.
    - Finds the matching, unexpired session in PostgreSQL.
    - Loads the associated user.
  * If valid, the guard attaches the user to req.user and returns true, allowing the controller to run.
  * If invalid, missing, expired, or logged out, it throws UnauthorizedException and Nest returns HTTP 401.
 */