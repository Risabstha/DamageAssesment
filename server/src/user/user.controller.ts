import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { RolesGuard } from '../common/guards/roles/roles.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { RoleName } from '../database/entities/role.entity.js';
import { UserService } from './user.service.js';
import {
  AdminUserUpdatePipe,
  DeleteUsersPipe,
  PasswordUpdatePipe,
  ProfileUpdatePipe,
  RolePipe,
  UserEmailPipe,
  UserPaginationPipe,
} from './user.pipes.js';
import type { AdminUserUpdate, PasswordUpdate } from './user.pipes.js';
import type { PaginationInput } from '../common/pipes/pagination.pipes.js';
import { sessionCookies } from '../auth/session.service.js';

@Controller('api/user')
@UseGuards(AuthGuard, RolesGuard)
export class UserController {
  constructor(private readonly user: UserService) {}

  //* User endpoints
  @Get('me')        //* Auth Guards sends 403 Please signin if not authenticated
  async me(@Req() req: AuthenticatedRequest) {
    return {
      id: req.user.public_id,
      username: req.user.username,
      email: req.user.email,
    };
  }

  @Get('me/admin')
  @Roles(['admin', 'superadmin'])
  async adminMe(@Req() req: AuthenticatedRequest) {
    return {
      id: req.user.public_id,
      username: req.user.username,
      email: req.user.email,
      role: req.user.role,  //* includes the role of the admin user
    };
  }

  //? updates profile for the authenticated user (all roles)
  @Put('update-profile')
  async updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body(ProfileUpdatePipe) input: { username: string },
  ) {
    await this.user.updateProfile(req.user.public_id, input);
    return { message: 'Profile updated successfully' };
  }

  //? updates password for the authenticated user  (all roles)
  @Put('update-password')
  async updatePassword(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body(PasswordUpdatePipe) input: PasswordUpdate, //* validates (current, new and confirm pw) and transforms (to current and new pw) the request body for password update.
  ) {
    await this.user.updatePassword(req.user.public_id, input);
    res.clearCookie('damage_assessment_session', { path: '/' });
    return {
      success: true,
      message: 'Password updated successfully. Please sign in again.',
    };
  }

  @Put('update-profile/admin')
  @Roles(['admin', 'superadmin'])
  async updateAdminProfile(
    @Req() req: AuthenticatedRequest,
    @Body(ProfileUpdatePipe) input: { username: string },
  ) {
    return this.updateProfile(req, input);
  }

  @Put('update-password/admin')
  @Roles(['admin', 'superadmin'])
  async updateAdminPassword(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body(PasswordUpdatePipe) input: PasswordUpdate,
  ) {
    const result = await this.updatePassword(req, res, input);
    res.clearCookie(sessionCookies.admin, { path: '/' });
    return result;
  }

  //* Admin endpoints
  @Get('list/:page/:limit')
  @Roles(['admin', 'superadmin'])
  list(
    @Req() req: AuthenticatedRequest,
    @Param(UserPaginationPipe) pagination: PaginationInput,
  ) {
    return this.user.list(req.user.role, pagination);
  }

  @Get('role/:role/:page/:limit')
  @Roles(['admin', 'superadmin'])
  byRole(
    @Req() req: AuthenticatedRequest,
    @Param('role', RolePipe) role: RoleName,
    @Param(UserPaginationPipe) pagination: PaginationInput,
  ) {
    return this.user.list(req.user.role, pagination, role);
  }

  @Get('unverified/:page/:limit')
  @Roles(['admin', 'superadmin'])
  unverified(
    @Req() req: AuthenticatedRequest,
    @Param(UserPaginationPipe) pagination: PaginationInput,
  ) {
    return this.user.list(req.user.role, pagination, undefined, false);
  }

  @Get('verified/:page/:limit')
  @Roles(['admin', 'superadmin'])
  verified(
    @Req() req: AuthenticatedRequest,
    @Param(UserPaginationPipe) pagination: PaginationInput,
  ) {
    return this.user.list(req.user.role, pagination, undefined, true);
  }


  //? Superadmin can fetch all user by email, admin can fetch only non-superadmin users by email
  @Get('email')
  @Roles(['admin', 'superadmin'])
  byEmail(@Req() req: AuthenticatedRequest, @Query('email', UserEmailPipe) email: string) {
    return this.user.byEmail(email, req.user.role);
  }


  //? Superadmin endpoints
  @Put(':id')
  @Roles(['superadmin'])
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body(AdminUserUpdatePipe) input: AdminUserUpdate,
  ) {
    await this.user.update(id, input);
    return { success:true, message: 'User updated successfully' };
  } 
 
  @Put(':id/verify')      //* user status verify
  @Roles(['superadmin'])
  async verify(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    await this.user.verify(id);
    return { message: 'User status verified successfully' };
  }

  @Delete('many')
  @Roles(['superadmin'])
  async deleteMany(@Body(DeleteUsersPipe) ids: string[]) {
    await this.user.deleteMany(ids);
    return { success: true, message: 'Users deleted successfully' };
  }

  @Delete(':id')
  @Roles(['superadmin'])
  async delete(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    await this.user.deleteMany([id]);
    return { success: true, message: 'User deleted successfully' };
  }
}
