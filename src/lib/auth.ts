import "server-only";

import { betterAuth } from "better-auth";
import { PostgresDialect } from "kysely";
import { Pool } from "pg";
import { readAuthEnvironment } from "./auth-environment";
import { securePostgresClientConfig } from "./secure-postgres";

const environment = readAuthEnvironment(process.env);

const pool = new Pool({
  ...securePostgresClientConfig(environment.databaseUrl),
  max: 5,
  idleTimeoutMillis: 30_000,
});

export const auth = betterAuth({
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
