import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from '../../../auth/auth.service.js';
import { sessionCookies } from '../../../auth/session.service.js';
import { Reflector } from '@nestjs/core';           //* Reflector is a utility class that allows you to retrieve metadata attached to classes, methods, or handlers.
import { Roles } from '../../decorators/roles.decorator.js';

export interface AuthenticatedRequest extends Request {     //* along with Request interface, user is attached to it after authentication.
  user: Awaited<ReturnType<AuthService['requireUser']>>;    //* AuthService is a class and requireUser is its method that returns the authenticated user.
}

//? this Guard only checks if the user's session_token is valid or not 
//? It doesn't check for user roles or permissions; it only ensures the user is authenticated.
//? For Admin panel, we need to also check the user's roles for admin privileges.

//? This Class (Guard) ensures the user is authenticated before accessing protected routes. It is for users privilleges only. (User, Admin, Superadmin all use this for user privilleges)
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector   /* Reflector is used to retrieve metadata */) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const roles = this.reflector.getAllAndOverride(Roles, [context.getHandler(), context.getClass()]);    //* It reads the route’s @Roles(...) metadata.
    const adminOnly = roles && roles.every(role => role === 'admin' || role === 'superadmin');            //* This is true when the route has roles and all of them are admin or superadmin
    try {
      req.user = adminOnly
        ? await this.auth.requireUser(req, 'admin')
        : await this.auth.requireUser(req);
    } catch (error) {                                               //* clear cookies if the user is not authenticated due to UnauthorizedException
      /* 
      ! When unauthorizedException is thrown, it usually means:
       * The relevant cookie is missing or malformed.
       * The session isn’t found or has expired.
       * The associated user isn’t found or isn’t verified. 
      ! If unauthorized user --> requireUser throws UnauthorizedException('Please sign in.')  |||  The guard’s catch clears the cookie.
       */
      if (error instanceof UnauthorizedException) { 
        const res = context.switchToHttp().getResponse<Response>();
        res.clearCookie(sessionCookies[adminOnly ? 'admin' : 'user'], { path: '/' });
      }
      throw error;
    }
    return true;       
  }
}


 