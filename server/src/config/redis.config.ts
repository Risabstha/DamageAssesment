//? Creates and exports a unique identifier used as a NestJS dependency-injection token. It isn’t the configuration itself.
export const REDIS_CONFIG = Symbol('REDIS_CONFIG');           //* Unique identifier for NestJS dependency-injection token. symbol datatype of js/ts

//? It is a file for redis and email configurations used in the application.
export interface RedisConfig {
  redis: { host: string; port: number; password?: string };
  email: { service: string; user: string; password: string };
}

export function redisConfig(env: NodeJS.ProcessEnv): RedisConfig {
  const required = (key: string): string => {
    const value = env[key];
    if (!value) throw new Error(`Missing redis configuration: ${key}.`);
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



//? ====================================================================================================================

//? This code creates one label, stores it in REDIS_CONFIG, and exports it. Nest uses that exact label to match:
//?
//? provide: REDIS_CONFIG → “Store the configuration under this label.”
//? @Inject(REDIS_CONFIG) → “Give me the configuration stored under this label.”

//? ====================================================================================================================
