import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import {
  normalizeEmail,
  validatePassword,
  validateUsername,
} from '../auth/auth.validation.js';
import type { RoleName } from '../database/entities/role.entity.js';
import { LimitedPaginationParamsPipe } from '../common/pipes/pagination.pipes.js';
import { DeleteIdsPipe } from '../common/pipes/delete-ids.pipe.js';

export interface AdminUserUpdate {
  username?: string;
  role?: RoleName;
}

export interface PasswordUpdate {
  currentPassword: string;
  newPassword: string;
}

export class DeleteUsersPipe extends DeleteIdsPipe {
  constructor() { super('user'); }
}

export class UserPaginationPipe extends LimitedPaginationParamsPipe {}
export class RolePipe implements PipeTransform<unknown, RoleName> {
  transform(value: unknown): RoleName {
    if (value !== 'user' && value !== 'admin' && value !== 'superadmin')
      throw new BadRequestException('Role must be user, admin or superadmin.');
    return value;
  }
}

export class UserEmailPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    return normalizeEmail(value);
  }
}

export class ProfileUpdatePipe implements PipeTransform<
  unknown,
  { username: string }
> {
  transform(body: unknown): { username: string } {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).some((key) => key !== 'username') ||
      !('username' in body)
    )
      throw new BadRequestException('Provide a username.');
    return { username: validateUsername(body.username) };
  }
}

export class AdminUserUpdatePipe implements PipeTransform<
  unknown,
  AdminUserUpdate
> {
  transform(body: unknown): AdminUserUpdate {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      !Object.keys(body).length ||
      Object.keys(body).some((key) => key !== 'username' && key !== 'role')
    )
      throw new BadRequestException('Provide a username and/or role.');
    return {
      ...('username' in body
        ? { username: validateUsername(body.username) }
        : {}),
      ...('role' in body ? { role: new RolePipe().transform(body.role) } : {}),
    };
  }
}

export class PasswordUpdatePipe implements PipeTransform<
  unknown,
  PasswordUpdate
> {
  transform(body: unknown): PasswordUpdate {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).some(
        (key) =>
          !['currentPassword', 'newPassword', 'confirmPassword'].includes(key),
      ) ||
      !('currentPassword' in body) ||
      typeof body.currentPassword !== 'string' ||
      !body.currentPassword ||
      body.currentPassword.length > 128 ||
      !('newPassword' in body) ||
      typeof body.newPassword !== 'string' ||
      !('confirmPassword' in body) ||
      typeof body.confirmPassword !== 'string'
    )
      throw new BadRequestException(
        'Provide currentPassword, newPassword and confirmPassword.',
      );
    return {
      currentPassword: body.currentPassword,
      newPassword: validatePassword(body.newPassword, body.confirmPassword),
    };
  }
}
