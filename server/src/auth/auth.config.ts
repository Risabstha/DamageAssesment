export const AUTH_CONFIG = Symbol('AUTH_CONFIG');

export interface AuthConfig {
  pepper: string;
  superadmin: { username: string; email: string; password: string };
}

export function authConfig(env: NodeJS.ProcessEnv): AuthConfig {
  const required = (key: string): string => {
    const value = env[key];
    if (!value) throw new Error(`Missing authentication configuration: ${key}.`);
    return value;
  };
  return {
    pepper: required('pepper'),
    superadmin: {
      username: required('super_admin_username'),
      email: required('super_admin_email'),
      password: required('super_admin_password'),
    },
  };
}
