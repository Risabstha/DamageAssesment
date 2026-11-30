import { BadRequestException } from '@nestjs/common';

export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') {
    throw new BadRequestException('A valid email address is required.');
  }
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestException('A valid email address is required.');
  }
  return email;
}

export function validatePassword(password: string, confirmPassword: string): string {
  if (/\s/.test(password) || /\s/.test(confirmPassword)) {
    throw new BadRequestException('Password and confirm password cannot contain whitespace.');
  }
  if (password.length < 8 || password.length > 256) {
    throw new BadRequestException('Password must be between 8 and 256 characters.');
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new BadRequestException(
      'Password must contain at least one uppercase letter, one lowercase letter and one number.',
    );
  }
  if (password !== confirmPassword) {
    throw new BadRequestException('Passwords do not match.');
  }
  return password;
}
