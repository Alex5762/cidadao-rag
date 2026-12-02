import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "pg";
import {
  loadMigrations,
  migrationChecksum,
  runMigrations,
} from "./migrations";

const temporaryDirectories: string[] = [];

async function createMigrationDirectory(
  files: Record<string, string>
): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "cidadao-rag-migrations-"));
  temporaryDirectories.push(directory);
  await Promise.all(
    Object.entries(files).map(([filename, sql]) =>
      writeFile(join(directory, filename), sql, "utf-8")
    )
  );
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  );
});

function fakeClient(
  initialHistory: Array<{ version: string; filename: string; checksum: string }> = [],
  failOnSql?: string
) {
  const applied = [...initialHistory];
  const executedMigrations: string[] = [];
  const statements: string[] = [];

  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    const statement = sql.trim();
    statements.push(statement);

    if (statement.startsWith("SELECT version, filename, checksum FROM public.schema_migrations")) {
      return { rows: applied, rowCount: applied.length };
    }

    if (statement.startsWith("INSERT INTO public.schema_migrations")) {
      applied.push({
        version: String(values?.[0]),
        filename: String(values?.[1]),
        checksum: String(values?.[2]),
      });
      return { rows: [], rowCount: 1 };
    }

    if (statement.startsWith("CREATE TABLE migration_")) {
      if (statement === failOnSql) throw new Error("falha simulada na migration");
      executedMigrations.push(statement);
    }

    return { rows: [], rowCount: 0 };
  });

  return {
    client: { query } as unknown as Pick<Client, "query">,
    query,
    applied,
    executedMigrations,
    statements,
  };
}

describe("migrations", () => {
  it("ordena os arquivos pelo número da versão", async () => {
    const directory = await createMigrationDirectory({
      "0002_add_index.sql": "CREATE TABLE migration_two (id integer);",
      "0001_initial.sql": "CREATE TABLE migration_one (id integer);",
    });

    const migrations = await loadMigrations(directory);

    expect(migrations.map((migration) => migration.version)).toEqual(["0001", "0002"]);
  });

  it("rejeita arquivos SQL com nomes fora do padrão", async () => {
    const directory = await createMigrationDirectory({
      "initial.sql": "SELECT 1;",
    });

    await expect(loadMigrations(directory)).rejects.toThrow("nome de migration inválido");
  });

  it("rejeita números de versão duplicados", async () => {
    const directory = await createMigrationDirectory({
      "0001_initial.sql": "SELECT 1;",
      "0001_other.sql": "SELECT 2;",
    });

    await expect(loadMigrations(directory)).rejects.toThrow("versão de migration duplicada");
  });

  it("normaliza finais de linha antes de calcular o checksum", () => {
    expect(migrationChecksum("linha 1\r\nlinha 2")).toBe(
      migrationChecksum("linha 1\nlinha 2")
    );
  });

  it("aplica migrations em ordem e registra o checksum de cada uma", async () => {
    const directory = await createMigrationDirectory({
      "0002_second.sql": "CREATE TABLE migration_two (id integer);",
      "0001_first.sql": "CREATE TABLE migration_one (id integer);",
    });
    const fake = fakeClient();

    const result = await runMigrations(fake.client, directory);

    expect(result).toEqual({ applied: 2, total: 2 });
    expect(fake.statements[0]).toBe("SET search_path TO public, pg_temp");
    expect(fake.executedMigrations).toEqual([
      "CREATE TABLE migration_one (id integer);",
      "CREATE TABLE migration_two (id integer);",
    ]);
    expect(fake.applied.map((record) => record.version)).toEqual(["0001", "0002"]);
    expect(fake.statements.filter((statement) => statement === "COMMIT")).toHaveLength(2);
    expect(fake.statements.at(-1)).toContain("pg_advisory_unlock");
  });

  it("não reaplica migrations já registradas", async () => {
    const directory = await createMigrationDirectory({
      "0001_first.sql": "CREATE TABLE migration_one (id integer);",
    });
    const fake = fakeClient();

    await runMigrations(fake.client, directory);
    const secondRun = await runMigrations(fake.client, directory);

    expect(secondRun).toEqual({ applied: 0, total: 1 });
    expect(fake.executedMigrations).toHaveLength(1);
  });

  it("falha quando uma migration aplicada foi editada", async () => {
    const directory = await createMigrationDirectory({
      "0001_first.sql": "CREATE TABLE migration_one (id integer);",
    });
    const fake = fakeClient();

    await runMigrations(fake.client, directory);
    const beginCount = fake.statements.filter((statement) => statement === "BEGIN").length;
    await writeFile(
      join(directory, "0001_first.sql"),
      "CREATE TABLE migration_one (id bigint);",
      "utf-8"
    );

    await expect(runMigrations(fake.client, directory)).rejects.toThrow(
      "foi modificada após aplicação"
    );
    expect(fake.statements.filter((statement) => statement === "BEGIN")).toHaveLength(
      beginCount
    );
  });

  it("reverte a transação e não registra a versão se o SQL falhar", async () => {
    const failingSql = "CREATE TABLE migration_broken (id integer);";
    const directory = await createMigrationDirectory({
      "0001_broken.sql": failingSql,
    });
    const fake = fakeClient([], failingSql);

    await expect(runMigrations(fake.client, directory)).rejects.toThrow(
      "falha simulada na migration"
    );

    expect(fake.statements).toContain("ROLLBACK");
    expect(fake.applied).toHaveLength(0);
    expect(fake.statements.at(-1)).toContain("pg_advisory_unlock");
  });

  it("falha quando o histórico aponta para uma migration removida", async () => {
    const directory = await createMigrationDirectory({
      "0002_second.sql": "CREATE TABLE migration_two (id integer);",
    });
    const fake = fakeClient([
      { version: "0001", filename: "0001_first.sql", checksum: "checksum-antigo" },
    ]);

    await expect(runMigrations(fake.client, directory)).rejects.toThrow(
      "consta no banco, mas não existe no repositório"
    );
    expect(fake.executedMigrations).toHaveLength(0);
  });
});
