import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { assertLocalAuthSchemaDatabaseUrl } from "../src/lib/auth-schema-connection";
import { loadMigrations, runMigrations } from "../src/lib/migrations";

const EXPECTED_MODEL = "gemini-embedding-001";
const EXPECTED_FINGERPRINT =
  "7926e0d20adff12e9923fa9e570a4d7a7c6d1658ab06d74e49ca12dd4d2fa068";

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main(): Promise<void> {
  const rawDatabaseUrl = process.env.NEON_RECONCILIATION_TEST_DATABASE_URL;
  if (!rawDatabaseUrl) {
    throw new Error(
      "NEON_RECONCILIATION_TEST_DATABASE_URL é obrigatória para a simulação descartável."
    );
  }

  // The target is restricted to a fresh loopback database dedicated to this CI job.
  const connectionString = assertLocalAuthSchemaDatabaseUrl(rawDatabaseUrl);
  const databaseUrl = new URL(connectionString);
  if (
    databaseUrl.pathname !== "/neon_reconciliation_test" ||
    databaseUrl.search ||
    databaseUrl.hash
  ) {
    throw new Error(
      "O teste só pode usar o banco local neon_reconciliation_test, sem parâmetros extras."
    );
  }

  const client = new Client({
    connectionString,
    ssl: false,
    connectionTimeoutMillis: 5_000,
    application_name: "cidadao-rag-neon-reconciliation-test",
  });
  let connected = false;
  let temporaryDirectory: string | null = null;

  try {
    await client.connect();
    connected = true;

    const fixturePath = join(
      process.cwd(),
      "db",
      "test-fixtures",
      "neon-existing-schema.sql"
    );
    const migrationDirectory = join(process.cwd(), "db", "migrations");
    const fixtureSql = await readFile(fixturePath, "utf-8");
    await client.query(fixtureSql);

    const before = await client.query<{ table_count: string; column_count: string }>(`
      SELECT
        (SELECT COUNT(*) FROM information_schema.tables
          WHERE table_schema = 'public' AND table_type = 'BASE TABLE')::text AS table_count,
        (SELECT COUNT(*) FROM information_schema.columns
          WHERE table_schema = 'public')::text AS column_count
    `);
    requireCondition(
      before.rows[0]?.table_count === "4" && before.rows[0]?.column_count === "29",
      "Fixture legado deve iniciar com exatamente quatro tabelas e 29 colunas públicas."
    );

    const missingHistory = await client.query<{ exists: boolean }>(`
      SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists
    `);
    const authBefore = await client.query<{ exists: boolean }>(`
      SELECT EXISTS (
        SELECT 1 FROM pg_namespace WHERE nspname = 'auth'
      ) AS exists
    `);
    requireCondition(
      missingHistory.rows[0]?.exists === false && authBefore.rows[0]?.exists === false,
      "Fixture deve começar sem schema auth e sem histórico schema_migrations."
    );

    const vectorLiteral = `[${Array.from({ length: 768 }, () => "0").join(",")}]`;
    const document = await client.query<{ id: string }>(`
      INSERT INTO public.documentos (fonte, uri_oficial, titulo)
      VALUES ('synthetic-test', 'urn:synthetic:neon-reconciliation', 'Documento sintético de teste')
      RETURNING id
    `);
    const documentId = document.rows[0]?.id;
    requireCondition(documentId, "Não foi possível inserir documento sintético para o teste.");

    async function insertChunk(input: {
      ordinal: number;
      embedding: string | null;
    }): Promise<string> {
      const result = await client.query<{ id: string }>(`
        INSERT INTO public.trechos (
          documento_id, ordinal, texto, conteudo_hash, embedding
        )
        SELECT $1::bigint, $2::integer,
          'trecho sintético ' || $2::integer::text,
          'synthetic-hash-' || $2::integer::text,
          $3::vector
        RETURNING id
      `, [documentId, input.ordinal, input.embedding]);
      const id = result.rows[0]?.id;
      requireCondition(id, "Não foi possível inserir trecho sintético.");
      return id;
    }

    const ids = {
      firstEmbedded: await insertChunk({ ordinal: 1, embedding: vectorLiteral }),
      secondEmbedded: await insertChunk({ ordinal: 2, embedding: vectorLiteral }),
      noEmbedding: await insertChunk({ ordinal: 3, embedding: null }),
    };

    // A temporary relation can shadow unqualified table names unless pg_temp
    // is explicitly placed after public in the runner's search_path.
    await client.query(`
      CREATE TEMP TABLE trechos (
        id bigint,
        embedding vector(768),
        embedding_model text,
        embedding_fingerprint text
      )
    `);
    await client.query(`
      INSERT INTO pg_temp.trechos (id, embedding)
      VALUES (999999, $1::vector)
    `, [vectorLiteral]);

    // Simulate a caller/role with a non-public schema first in search_path.
    // The runner must still create migration history and application objects in public.
    await client.query("CREATE SCHEMA migration_runner_shadow");
    await client.query("SET search_path TO migration_runner_shadow, public");

    const firstRun = await runMigrations(client, migrationDirectory);
    requireCondition(
      firstRun.total === 2 && firstRun.applied === 2,
      "A primeira execução deve aplicar exatamente as migrations 0001 e 0002 no schema legado."
    );

    const searchPathCheck = await client.query<{
      current_schema: string;
      configured_search_path: string;
      public_history: boolean;
      shadow_history: boolean;
      shadow_documents: boolean;
      temp_trechos_exists: boolean;
    }>(`
      SELECT
        current_schema() AS current_schema,
        current_setting('search_path') AS configured_search_path,
        to_regclass('public.schema_migrations') IS NOT NULL AS public_history,
        to_regclass('migration_runner_shadow.schema_migrations') IS NOT NULL AS shadow_history,
        to_regclass('migration_runner_shadow.documentos') IS NOT NULL AS shadow_documents,
        to_regclass('pg_temp.trechos') IS NOT NULL AS temp_trechos_exists
    `);
    requireCondition(
      searchPathCheck.rows[0]?.current_schema === "public" &&
        searchPathCheck.rows[0]?.configured_search_path === "public, pg_temp" &&
        searchPathCheck.rows[0]?.public_history === true &&
        searchPathCheck.rows[0]?.shadow_history === false &&
        searchPathCheck.rows[0]?.shadow_documents === false &&
        searchPathCheck.rows[0]?.temp_trechos_exists === true,
      "O runner deve priorizar public sobre o schema alternativo e pg_temp, mantendo o histórico e as tabelas no schema correto."
    );

    const temporaryChunk = await client.query<{
      embedding_model: string | null;
      embedding_fingerprint: string | null;
    }>(`
      SELECT embedding_model, embedding_fingerprint
      FROM pg_temp.trechos
      WHERE id = 999999
    `);
    requireCondition(
      temporaryChunk.rows.length === 1 &&
        temporaryChunk.rows[0]?.embedding_model === null &&
        temporaryChunk.rows[0]?.embedding_fingerprint === null,
      "O backfill não deve atualizar a tabela temporária homônima; deve atingir public.trechos."
    );

    const columnsAfter = await client.query<{ column_count: string }>(`
      SELECT COUNT(*)::text AS column_count
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name <> 'schema_migrations'
    `);
    requireCondition(
      columnsAfter.rows[0]?.column_count === "31",
      "Após 0001, o schema público deve conter 31 colunas."
    );

    const metadataColumns = await client.query<{ column_name: string; data_type: string }>(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'trechos'
        AND column_name IN ('embedding_model', 'embedding_fingerprint')
      ORDER BY column_name
    `);
    requireCondition(
      metadataColumns.rows.length === 2 &&
        metadataColumns.rows.every((row) => row.data_type === "text"),
      "0001 deve adicionar as duas colunas text de metadados de embedding."
    );

    const chunkRows = await client.query<{
      id: string;
      embedding_model: string | null;
      embedding_fingerprint: string | null;
    }>(`
      SELECT id, embedding_model, embedding_fingerprint
      FROM public.trechos
      WHERE id = ANY($1::bigint[])
    `, [Object.values(ids)]);
    const chunkById = new Map(chunkRows.rows.map((row) => [row.id, row]));

    for (const id of [ids.firstEmbedded, ids.secondEmbedded]) {
      const updated = chunkById.get(id);
      requireCondition(
        updated?.embedding_model === EXPECTED_MODEL &&
          updated.embedding_fingerprint === EXPECTED_FINGERPRINT,
        "Cada linha sintética com embedding deve receber os metadados fixos da 0001."
      );
    }

    const noEmbedding = chunkById.get(ids.noEmbedding);
    requireCondition(
      noEmbedding?.embedding_model === null && noEmbedding.embedding_fingerprint === null,
      "A linha sem embedding não deve receber metadados."
    );

    const authTables = await client.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'auth' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    const expectedAuthTables = ["account", "session", "user", "verification"];
    requireCondition(
      expectedAuthTables.every((name) => authTables.rows.some((row) => row.table_name === name)),
      "0002 deve criar as quatro tabelas do Better Auth no schema auth."
    );

    const authDefault = await client.query<{ column_default: string | null }>(`
      SELECT column_default
      FROM information_schema.columns
      WHERE table_schema = 'auth' AND table_name = 'user' AND column_name = 'accessTier'
    `);
    requireCondition(
      authDefault.rows[0]?.column_default?.includes("visitante") === true,
      "0002 deve definir visitante como default de auth.user.accessTier."
    );

    const history = await client.query<{
      version: string; filename: string; checksum: string;
    }>(`
      SELECT version, filename, checksum
      FROM public.schema_migrations
      ORDER BY version
    `);
    const sourceMigrations = await loadMigrations(migrationDirectory);
    requireCondition(
      history.rows.length === 2 &&
        history.rows.every((row, index) => {
          const source = sourceMigrations[index];
          return source !== undefined &&
            row.version === source.version &&
            row.filename === source.filename &&
            row.checksum === source.checksum &&
            /^[a-f0-9]{64}$/.test(row.checksum);
        }),
      "O histórico deve registrar 0001/0002 com os nomes e checksums SHA-256 dos arquivos versionados."
    );

    // Simulate a broken next migration. The runner must roll back its DDL and
    // not write version 0003 to schema_migrations.
    temporaryDirectory = await mkdtemp(join(tmpdir(), "cidadao-rag-reconcile-"));
    for (const migration of sourceMigrations) {
      await copyFile(join(migrationDirectory, migration.filename), join(temporaryDirectory, migration.filename));
    }
    await writeFile(
      join(temporaryDirectory, "0003_forced_failure.sql"),
      [
        "CREATE TABLE public.neon_reconciliation_rollback_probe (id integer PRIMARY KEY);",
        "SELECT 1 / 0;",
        "",
      ].join("\n"),
      "utf-8"
    );

    await runMigrations(client, temporaryDirectory).then(
      () => { throw new Error("A migration sintética 0003 deveria falhar para validar rollback."); },
      (error: unknown) => {
        if (!(error instanceof Error) || !/division by zero/i.test(error.message)) throw error;
      }
    );

    const rollbackCheck = await client.query<{ probe_exists: boolean; version_recorded: boolean }>(`
      SELECT
        to_regclass('public.neon_reconciliation_rollback_probe') IS NOT NULL AS probe_exists,
        EXISTS (SELECT 1 FROM public.schema_migrations WHERE version = '0003') AS version_recorded
    `);
    requireCondition(
      rollbackCheck.rows[0]?.probe_exists === false &&
        rollbackCheck.rows[0]?.version_recorded === false,
      "Uma migration que falha deve reverter seu DDL e não registrar a versão no histórico."
    );

    const secondRun = await runMigrations(client, migrationDirectory);
    requireCondition(
      secondRun.total === 2 && secondRun.applied === 0,
      "Após a falha simulada, a segunda execução oficial deve ser idempotente (0 aplicadas)."
    );

    console.log(
      "Reconciliação validada em PostgreSQL descartável: fixture legado 4 tabelas/29 colunas; 0001 adicionou as duas colunas e atualizou somente as linhas sintéticas com embedding; 0002 criou auth; checksums conferidos; rollback e idempotência aprovados."
    );
  } finally {
    if (connected) await client.end();
    if (temporaryDirectory) {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }
}

main().catch((error: unknown) => {
  console.error("Falha na simulação de reconciliação Neon:", error);
  process.exitCode = 1;
});
