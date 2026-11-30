import { Pool } from "pg";
import { readAuthEnvironment } from "./auth-environment";
import { securePostgresClientConfig } from "./secure-postgres";
import { createAuth } from "./auth-config";

const environment = readAuthEnvironment(process.env);

const pool = new Pool({
  ...securePostgresClientConfig(environment.databaseUrl),
  max: 5,
  idleTimeoutMillis: 30_000,
});

export const auth = createAuth(pool, environment);
