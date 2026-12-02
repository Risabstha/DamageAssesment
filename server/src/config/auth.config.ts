export const AUTH_CONFIG = Symbol('AUTH_CONFIG');

export interface AuthConfig {
  pepper: string;
  frontendUrl: string;
  superadmin: { username: string; email: string; password: string };
}

export function authConfig(env: NodeJS.ProcessEnv): AuthConfig {
  const required = (key: string): string => {
    const value = env[key];
    if (!value)
      throw new Error(`Missing authentication configuration: ${key}.`);
    return value;
  };
  let frontendUrl: URL;
  try {
    frontendUrl = new URL(required('FRONTEND_URL'));
  } catch {
    throw new Error('FRONTEND_URL must be a valid frontend origin.');
  }
  if (
    !['http:', 'https:'].includes(frontendUrl.protocol) ||
    frontendUrl.username ||
    frontendUrl.password ||
    frontendUrl.pathname !== '/' ||
    frontendUrl.search ||
    frontendUrl.hash ||
    (env.NODE_ENV === 'production' && frontendUrl.protocol !== 'https:')
  ) {
    throw new Error(
      'FRONTEND_URL must be an HTTP(S) origin and use HTTPS in production.',
    );
  }
  return {
    pepper: required('pepper'),
    frontendUrl: frontendUrl.origin,
    superadmin: {
      username: required('super_admin_username'),
      email: required('super_admin_email'),
      password: required('super_admin_password'),
    },
  };
}
