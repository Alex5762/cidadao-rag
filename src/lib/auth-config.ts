import { betterAuth } from "better-auth";
import { PostgresDialect } from "kysely";
import type { Pool } from "pg";

export interface AuthRuntimeConfig {
  baseURL: string;
  secret: string;
}

/**
 * Fonte única das opções Better Auth usadas em runtime e pelo gerador de schema.
 * A Pool é injetada para que o gerador use um PostgreSQL descartável no CI.
 */
export function createAuth(pool: Pool, environment: AuthRuntimeConfig) {
  return betterAuth({
    baseURL: environment.baseURL,
    secret: environment.secret,
    database: {
      dialect: new PostgresDialect({ pool }),
      type: "postgres",
      schemaName: "auth",
    },
    trustedOrigins: [environment.baseURL],
    emailAndPassword: {
      // Cadastro/login permanecem desativados até configurar verificação de e-mail.
      enabled: false,
    },
    user: {
      additionalFields: {
        accessTier: {
          type: ["visitante", "assinante", "admin"],
          required: true,
          defaultValue: "visitante",
          input: false,
        },
      },
    },
  });
}
