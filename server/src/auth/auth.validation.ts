import { BadRequestException } from '@nestjs/common';

//? Normalizes and validates an email address, ensuring it is in a proper format and within length constraints.
export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') {
    throw new BadRequestException('A valid email address is required.');
  }
  const email = value.trim().toLowerCase();
  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestException('A valid email address is required.');
  }
  return email;
}


//? Validates the password and confirm password fields, ensuring they meet security requirements and match each other.
export function validatePassword(password: string, confirmPassword: string): string {
  if (/\s/.test(password) || /\s/.test(confirmPassword)) {
    throw new BadRequestException('Password and confirm password cannot contain whitespace.');
  }
  if (password.length < 8 || password.length > 128) {
    throw new BadRequestException('Password must be between 8 and 128 characters.');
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
