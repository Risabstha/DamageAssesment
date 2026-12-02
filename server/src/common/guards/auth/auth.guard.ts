import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../../../auth/auth.service.js';

export interface AuthenticatedRequest extends Request {     //* along with Request interface, user is attached to it after authentication.
  user: Awaited<ReturnType<AuthService['requireUser']>>;    //* AuthService is a class and requireUser is its method that returns the authenticated user.
}

//? this Guard only checks if the user's session_token is valid or not 
//? It doesn't check for user roles or permissions; it only ensures the user is authenticated.
//? For Admin panel, we need to also check the user's roles for admin privileges.

//? This Class (Guard) ensures the user is authenticated before accessing protected routes. It is for users privilleges only. (User, Admin, Superadmin all use this for user privilleges)
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    req.user = await this.auth.requireUser(req);     //* It attaches the user data including their role to the request: which can then be used by other guards or route handlers to enforce authorization.
    return true;       
  }
}


 