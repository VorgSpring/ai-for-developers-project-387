import { z } from 'zod';

const databaseUrlSchema = z.url({ protocol: /^postgres(ql)?$/ });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: databaseUrlSchema.optional(),
  // Docker Compose passes an empty string when the variable is not set on the host.
  OWNER_PASSWORD: z
    .string()
    .optional()
    .transform((password) => password || undefined),
});

const migrationEnvSchema = z.object({ DATABASE_URL: databaseUrlSchema });

export type Config = z.infer<typeof envSchema>;

function parseEnv<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export const parseConfig = (env: NodeJS.ProcessEnv): Config => parseEnv(envSchema, env);

/** Migrations need only the database, so they run without the owner password. */
export const parseMigrationConfig = (env: NodeJS.ProcessEnv) => parseEnv(migrationEnvSchema, env);
