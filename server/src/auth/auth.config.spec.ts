import { authConfig } from './auth.config.js';

describe('auth configuration', () => {
  it.each(['pepper', 'super_admin_username', 'super_admin_email', 'super_admin_password'])(
    'fails explicitly when %s is missing',
    (key) => {
      const env: NodeJS.ProcessEnv = {
        pepper: 'test-only-pepper',
        super_admin_username: 'testsuperadmin',
        super_admin_email: 'testsuperadmin@example.com',
        super_admin_password: 'test-only-password',
      };
      delete env[key];
      expect(() => authConfig(env)).toThrow(`Missing authentication configuration: ${key}.`);
    },
  );
});
