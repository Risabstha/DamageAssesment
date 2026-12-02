import { authConfig } from '../config/auth.config.js';

describe('auth configuration', () => {
  it.each(['pepper', 'super_admin_username', 'super_admin_email', 'super_admin_password'])(
    'fails explicitly when %s is missing',
    (key) => {
      const env: NodeJS.ProcessEnv = {
        pepper: 'test-only-pepper',
        FRONTEND_URL: 'http://localhost:5173',
        super_admin_username: 'testsuperadmin',
        super_admin_email: 'testsuperadmin@example.com',
        super_admin_password: 'test-only-password',
      };
      delete env[key];
      expect(() => authConfig(env)).toThrow(`Missing authentication configuration: ${key}.`);
    },
  );

  it('requires an HTTPS frontend origin in production', () => {
    const env = {
      pepper: 'test-only-pepper', super_admin_username: 'admin',
      super_admin_email: 'admin@example.com', super_admin_password: 'password',
      FRONTEND_URL: 'http://localhost:5173', NODE_ENV: 'production',
    };
    expect(() => authConfig(env)).toThrow('HTTPS');
    expect(authConfig({ ...env, FRONTEND_URL: 'https://example.com' }).frontendUrl).toBe('https://example.com');
    expect(() => authConfig({ ...env, FRONTEND_URL: 'https://example.com/path' })).toThrow('origin');
  });
});
