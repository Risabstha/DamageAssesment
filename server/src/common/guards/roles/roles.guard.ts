import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { Roles } from '../../decorators/roles.decorator.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  //? Determines if the current request can be activated based on the user's roles.
  //? Throws UnauthorizedException if the user is not signed in.
  //? Throws ForbiddenException if the user does not have the required role.
  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride(Roles, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!roles) return true; //* If a route doesn't have a @Roles() decorator, this Guard allows it.

    const req = context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>();
    if (!req.user) throw new UnauthorizedException('Please sign in.');
    if (!roles.includes(req.user.role))       //* users record are checked on db on AuthGuard, so we can trust the role here.
      throw new ForbiddenException(
        'You do not have permission to access this resource.',
      );
    return true;
  }
}

/* 
? Example usage of RolesGuard for admin-only routes 
@UseGuards(AuthGuard, RolesGuard)
@Roles(['admin', 'superadmin'])
@Get('admin-only')
*/
