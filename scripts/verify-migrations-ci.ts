import { Client } from "pg";
import { join } from "node:path";
import { assertLocalAuthSchemaDatabaseUrl } from "../src/lib/auth-schema-connection";
import { loadMigrations, runMigrations } from "../src/lib/migrations";

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main(): Promise<void> {
  const rawDatabaseUrl = process.env.AUTH_MIGRATION_TEST_DATABASE_URL;
  if (!rawDatabaseUrl) {
    throw new Error("AUTH_MIGRATION_TEST_DATABASE_URL é obrigatória para o teste de migrations.");
  }

  // A validação limita este cliente ao PostgreSQL descartável em loopback.
  // TLS fica desativado apenas neste serviço local e efêmero do GitHub Actions.
  const connectionString = assertLocalAuthSchemaDatabaseUrl(rawDatabaseUrl);
  const databaseUrl = new URL(connectionString);
  if (databaseUrl.pathname !== "/auth_migration_test" || databaseUrl.search || databaseUrl.hash) {
    throw new Error("O runner de teste só pode usar o banco local auth_migration_test, sem parâmetros extras.");
  }

  const client = new Client({
    connectionString,
    ssl: false,
    connectionTimeoutMillis: 5_000,
  });
  let connected = false;

  try {
    await client.connect();
    connected = true;

    const migrationDirectory = join(process.cwd(), "db", "migrations");
    const firstRun = await runMigrations(client, migrationDirectory);
    requireCondition(
      firstRun.total === 2 && firstRun.applied === 2,
      "Primeira execução deveria aplicar exatamente as migrations 0001 e 0002."
    );

    const secondRun = await runMigrations(client, migrationDirectory);
    requireCondition(
      secondRun.total === 2 && secondRun.applied === 0,
      "Segunda execução deveria reconhecer as duas migrations sem reaplicá-las."
    );

    const sourceMigrations = await loadMigrations(migrationDirectory);
    const history = await client.query<{ version: string; filename: string; checksum: string }>(
      "SELECT version, filename, checksum FROM public.schema_migrations ORDER BY version"
    );
    requireCondition(
      history.rows.length === sourceMigrations.length &&
        history.rows.every((row, index) => {
          const source = sourceMigrations[index];
          return (
            source !== undefined &&
            row.version === source.version &&
            row.filename === source.filename &&
            row.checksum === source.checksum &&
            /^[a-f0-9]{64}$/.test(row.checksum)
          );
        }),
      "Histórico de migrations ou checksums SHA-256 não corresponde aos arquivos versionados."
    );

    const authTables = await client.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'auth' AND table_type = 'BASE TABLE' ORDER BY table_name"
    );
    const actualTables = authTables.rows.map((row) => row.table_name);
    const expectedTables = ["account", "session", "user", "verification"];
    requireCondition(
      expectedTables.every((table) => actualTables.includes(table)),
      "O runner não criou todas as tabelas esperadas no schema auth."
    );

    const vectorExtension = await client.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'"
    );
    requireCondition(
      vectorExtension.rowCount === 1,
      "A extensão pgvector não foi habilitada pela baseline 0001."
    );

    console.log(
      "Migration runner validado: 0001 e 0002 aplicadas; segunda execução idempotente; checksums e schema auth conferidos."
    );
  } finally {
    if (connected) await client.end();
  }
}

main().catch((error: unknown) => {
  console.error("Falha na verificação do runner de migrations:", error);
  process.exitCode = 1;
});
