import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Client } from "pg";
import { withTransaction } from "./transaction";

const MIGRATION_FILENAME = /^(\d{4})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;
const MIGRATION_LOCK_ID = "76120420261130";

export interface DatabaseMigration {
  version: string;
  filename: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  version: string;
  filename: string;
  checksum: string;
}

export interface MigrationRunResult {
  applied: number;
  total: number;
}

function normalizeSql(sql: string): string {
  return sql.replace(/\r\n/g, "\n");
}

export function migrationChecksum(sql: string): string {
  return createHash("sha256").update(normalizeSql(sql), "utf-8").digest("hex");
}

export async function loadMigrations(directory: string): Promise<DatabaseMigration[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const filenames = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name);

  const migrations = filenames.map((filename) => {
    const match = MIGRATION_FILENAME.exec(filename);
    if (!match) {
      throw new Error("nome de migration inválido: " + filename + "; use NNNN_descricao.sql");
    }
    return { filename, version: match[1] };
  });

  migrations.sort((a, b) => a.version.localeCompare(b.version));

  for (let index = 1; index < migrations.length; index++) {
    if (migrations[index - 1].version === migrations[index].version) {
      throw new Error("versão de migration duplicada: " + migrations[index].version);
    }
  }

  if (migrations.length === 0) {
    throw new Error("nenhuma migration SQL encontrada em " + directory);
  }

  return Promise.all(
    migrations.map(async ({ filename, version }) => {
      const sql = await readFile(join(directory, filename), "utf-8");
      if (!sql.trim()) throw new Error("migration vazia: " + filename);
      return { filename, version, sql, checksum: migrationChecksum(sql) };
    })
  );
}

export function validateMigrationHistory(
  migrations: DatabaseMigration[],
  applied: AppliedMigration[]
): void {
  const available = new Map(migrations.map((migration) => [migration.version, migration]));

  for (const record of applied) {
    const migration = available.get(record.version);
    if (!migration) {
      throw new Error(
        "migration " + record.version + " consta no banco, mas não existe no repositório"
      );
    }
    if (record.filename !== migration.filename) {
      throw new Error(
        "nome da migration " + record.version + " foi alterado: banco=" +
        record.filename + ", repo=" + migration.filename
      );
    }
    if (record.checksum !== migration.checksum) {
      throw new Error(
        "migration " + record.version +
        " foi modificada após aplicação; crie uma nova migration em vez de editar a existente"
      );
    }
  }
}

/**
 * Aplica migrations em ordem, uma transação por arquivo.
 * Um advisory lock de sessão impede que dois loaders apliquem a mesma versão ao mesmo tempo.
 */
export async function runMigrations(
  client: Pick<Client, "query">,
  directory: string
): Promise<MigrationRunResult> {
  // Keep all unqualified migration objects and the history table in public,
  // regardless of a caller-provided or role-level search_path.
  await client.query("SET search_path TO public, pg_temp");
  await client.query("SELECT pg_advisory_lock($1::bigint)", [MIGRATION_LOCK_ID]);
  let operationFailed = false;

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version text PRIMARY KEY,
        filename text NOT NULL,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const migrations = await loadMigrations(directory);
    const historyResult = await client.query(
      "SELECT version, filename, checksum FROM public.schema_migrations ORDER BY version"
    );
    const applied = historyResult.rows as AppliedMigration[];

    validateMigrationHistory(migrations, applied);

    const appliedVersions = new Set(applied.map((record) => record.version));
    let appliedCount = 0;

    for (const migration of migrations) {
      if (appliedVersions.has(migration.version)) continue;

      await withTransaction(client, async () => {
        // SQL de migration é versionado e confiável; não recebe interpolação de parâmetros.
        await client.query(migration.sql);
        await client.query(
          "INSERT INTO public.schema_migrations (version, filename, checksum) VALUES ($1, $2, $3)",
          [migration.version, migration.filename, migration.checksum]
        );
      });

      appliedVersions.add(migration.version);
      appliedCount++;
    }

    return { applied: appliedCount, total: migrations.length };
  } catch (error) {
    operationFailed = true;
    throw error;
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock($1::bigint)", [MIGRATION_LOCK_ID]);
    } catch (unlockError) {
      if (!operationFailed) throw unlockError;
    }
  }
}
