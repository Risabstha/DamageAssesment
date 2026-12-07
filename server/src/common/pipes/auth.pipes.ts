import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import {
  normalizeEmail,
  validatePassword,
} from '../../auth/auth.validation.js';

export interface Credentials {
  email: string;
  password: string;
}
export interface Registration extends Credentials {
  username: string;
}
export interface EmailInput {
  email: string;
}
export interface OtpInput extends EmailInput {
  otp: string; 
}
export interface ResetInput extends EmailInput {
  resetToken: string;
  newPassword: string;
}
export interface VerificationInput {
  token: string;
}

// Pipes for validating and transforming authentication-related request bodies
export class RegistrationPipe implements PipeTransform<unknown, Registration> {
  transform(body: unknown): Registration {
    if (
      !body ||
      typeof body !== 'object' ||
      !('username' in body) ||
      typeof body.username !== 'string' ||
      !body.username.trim() ||
      !('email' in body) ||
      typeof body.email !== 'string' ||
      !body.email.trim() ||
      !('password' in body) ||
      typeof body.password !== 'string' ||
      !body.password.trim() ||
      !('confirmPassword' in body) ||
      typeof body.confirmPassword !== 'string' ||
      !body.confirmPassword.trim()
    ) {
      throw new BadRequestException(
        'All fields are required (username, email, password, confirmPassword).',
      );
    }
    const username = body.username.trim();
    if (username.length < 3 || username.length > 50)
      throw new BadRequestException(
        'Username must be between 3 and 50 characters.',
      );
    if (!/^[a-zA-Z0-9_ ]+$/.test(username))
      throw new BadRequestException(
        'Username can only contain letters, numbers, underscores and spaces.',
      );
    return {
      username,
      email: normalizeEmail(body.email),                                                  //* Normalizes and validates the email address
      password: validatePassword(body.password, body.confirmPassword),                    //* Validates the password and confirm password fields
    };
  }
}

export class LoginPipe implements PipeTransform<unknown, Credentials> {
  transform(body: unknown): Credentials {
    if (
      !body ||
      typeof body !== 'object' ||
      !('email' in body) ||
      typeof body.email !== 'string' ||
      !body.email.trim()
    )
      throw new BadRequestException('Email cannot be empty.');
    if (
      !('password' in body) ||
      typeof body.password !== 'string' ||
      !body.password.trim()
    )
      throw new BadRequestException('Password cannot be empty.');
    if (body.password.length > 100)
      throw new BadRequestException('Password must be at most 100 characters.');
    return { email: normalizeEmail(body.email), password: body.password };
  }
}

export class EmailPipe implements PipeTransform<unknown, EmailInput> {
  transform(body: unknown): EmailInput {
    if (!body || typeof body !== 'object' || !('email' in body))
      throw new BadRequestException('A valid email address is required.');
    return { email: normalizeEmail(body.email) };
  }
}

export class OtpPipe implements PipeTransform<unknown, OtpInput> {
  transform(body: unknown): OtpInput {
    const { email } = new EmailPipe().transform(body);
    if (
      !body ||
      typeof body !== 'object' ||
      !('otp' in body) ||
      typeof body.otp !== 'string' ||
      !/^\d{6}$/.test(body.otp.trim())
    )
      throw new BadRequestException('OTP must contain exactly six digits.');
    return { email, otp: body.otp.trim() };
  }
}

export class ResetPasswordPipe implements PipeTransform<unknown, ResetInput> {
  transform(body: unknown): ResetInput {
    const { email } = new EmailPipe().transform(body);
    if (
      !body ||
      typeof body !== 'object' ||
      !('resetToken' in body) ||
      typeof body.resetToken !== 'string' ||
      !/^[0-9a-f]{64}$/.test(body.resetToken) ||
      !('newPassword' in body) ||
      typeof body.newPassword !== 'string' ||
      !body.newPassword ||
      !('confirmPassword' in body) ||
      typeof body.confirmPassword !== 'string' ||
      !body.confirmPassword
    )
      throw new BadRequestException(
        'A reset token, newPassword and confirmPassword are required.',
      );
    return {
      email,
      resetToken: body.resetToken,
      newPassword: validatePassword(body.newPassword, body.confirmPassword),
    };
  }
}

export class VerificationTokenPipe implements PipeTransform<
  unknown,
  VerificationInput
> {
  transform(body: unknown): VerificationInput {
    if (
      !body ||
      typeof body !== 'object' ||
      !('token' in body) ||
      typeof body.token !== 'string' ||
      !/^[0-9a-f]{64}$/.test(body.token)
    )
      throw new BadRequestException({
        message: 'Invalid verification link.',
        code: 'VERIFICATION_INVALID',
      });
    return { token: body.token };
  }
}
