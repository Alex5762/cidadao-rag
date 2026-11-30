import { join } from "node:path";
import pg from "pg";
import { createSecurePostgresClient } from "../src/lib/secure-postgres";
import { runMigrations } from "../src/lib/migrations";

const DIRECT = process.env.DATABASE_URL_DIRECT || "";
const POOLED = process.env.DATABASE_URL || "";
const DB_URL = DIRECT || POOLED;

async function main(): Promise<void> {
  if (!/^(postgres|postgresql):\/\//i.test(DB_URL)) {
    throw new Error(
      "defina DATABASE_URL_DIRECT (preferencial) ou DATABASE_URL para aplicar migrations"
    );
  }
  if (!DIRECT) {
    console.warn("AVISO: DATABASE_URL_DIRECT ausente; usando DATABASE_URL para DDL.");
  }

  const client = createSecurePostgresClient(DB_URL);
  let connected = false;

  try {
    await client.connect();
    connected = true;
    const result = await runMigrations(
      client,
      join(process.cwd(), "db", "migrations")
    );
    console.log(
      "migrations concluídas: " + result.applied +
      " aplicadas nesta execução; " + result.total + " no total"
    );
  } finally {
    if (connected) await client.end();
  }
}

main().catch((error: unknown) => {
  console.error("Falha ao aplicar migrations:", error);
  process.exitCode = 1;
});
