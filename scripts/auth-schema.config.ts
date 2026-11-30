import { Pool } from "pg";
import { createAuth } from "../src/lib/auth-config";

const connectionString = process.env.AUTH_SCHEMA_DATABASE_URL;
if (!connectionString) {
  throw new Error("AUTH_SCHEMA_DATABASE_URL é obrigatória para gerar o schema local.");
}

const databaseUrl = new URL(connectionString);
if (
  !["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname) ||
  !["postgres:", "postgresql:"].includes(databaseUrl.protocol)
) {
  throw new Error("O gerador de schema só pode usar PostgreSQL local/descartável.");
}

const pool = new Pool({
  connectionString,
  max: 2,
});

export const auth = createAuth(pool, {
  baseURL: "http://localhost:3000",
  secret: "local-schema-generator-secret-not-for-runtime-use",
});
