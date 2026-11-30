import { Pool } from "pg";
import { assertLocalAuthSchemaDatabaseUrl } from "../src/lib/auth-schema-connection";
import { createAuth } from "../src/lib/auth-config";

const connectionString = process.env.AUTH_SCHEMA_DATABASE_URL;
if (!connectionString) {
  throw new Error("AUTH_SCHEMA_DATABASE_URL é obrigatória para gerar o schema local.");
}

const databaseUrl = assertLocalAuthSchemaDatabaseUrl(connectionString);
const pool = new Pool({
  connectionString: databaseUrl,
  max: 2,
});

export const auth = createAuth(pool, {
  baseURL: "http://localhost:3000",
  secret: "local-schema-generator-secret-not-for-runtime-use",
});
