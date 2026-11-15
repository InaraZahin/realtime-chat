export interface Config {
  port: number;
  jwtSecret: string;
  dbPath: string;
  tokenTtlSeconds: number;
  clientDist?: string;
}

const DEV_SECRET = 'local-development-only-change-me';

/** Reads settings from the environment. A real JWT secret is required in production. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET ?? (production ? '' : DEV_SECRET);
  if (jwtSecret.length < 32 && production) {
    throw new Error('JWT_SECRET must be set to at least 32 characters in production');
  }
  return {
    port: Number(env.PORT ?? 3000),
    jwtSecret,
    dbPath: env.DB_PATH ?? 'data/chat.db',
    tokenTtlSeconds: Number(env.TOKEN_TTL_SECONDS ?? 60 * 60 * 24 * 7),
    clientDist: env.CLIENT_DIST,
  };
}
