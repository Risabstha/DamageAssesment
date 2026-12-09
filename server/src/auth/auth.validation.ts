import { BadRequestException } from '@nestjs/common';

export function validateUsername(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length < 3 || value.trim().length > 50)
    throw new BadRequestException('Username must be between 3 and 50 characters.');
  const username = value.trim();
  if (!/^[a-zA-Z0-9_ ]+$/.test(username))
    throw new BadRequestException('Username can only contain letters, numbers, underscores and spaces.');
  return username;
}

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
