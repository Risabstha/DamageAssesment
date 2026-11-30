export const PASSWORD_RESET_CONFIG = Symbol('PASSWORD_RESET_CONFIG');

export interface PasswordResetConfig {
  redis: { host: string; port: number; password?: string };
  email: { service: string; user: string; password: string };
}

export function passwordResetConfig(env: NodeJS.ProcessEnv): PasswordResetConfig {
  const required = (key: string): string => {
    const value = env[key];
    if (!value) throw new Error(`Missing password reset configuration: ${key}.`);
    return value;
  };
  const port = Number(required('REDIS_PORT'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('REDIS_PORT must be an integer between 1 and 65535.');
  }
  return {
    redis: { host: required('REDIS_HOST'), port, password: env.REDIS_PASSWORD || undefined },
    email: {
      service: required('EMAIL_SERVICE'),
      user: required('EMAIL_USER'),
      password: required('EMAIL_PASSWORD'),
    },
  };
}
