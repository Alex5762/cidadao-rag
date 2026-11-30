import { writeFile } from "node:fs/promises";
import { Client } from "pg";
import { securePostgresClientConfig } from "../src/lib/secure-postgres";
import { assertNeonReadOnlyAuditTarget } from "../src/lib/neon-audit-target";

interface RoleSafety {
  is_superuser: boolean;
  role_can_create_databases: boolean;
  can_create_database_objects: boolean;
  can_create_roles: boolean;
  has_role_memberships: boolean;
  can_replicate: boolean;
  can_bypass_rls: boolean;
  can_create_application_schema: boolean;
  owns_application_schema: boolean;
  can_read_application_data: boolean;
  can_write_application_relations: boolean;
  can_write_application_sequences: boolean;
}

interface DatabaseMetadata {
  database_name: string;
  role_name: string;
  server_version: string;
  transaction_read_only: string;
}

async function main(): Promise<void> {
  const rawDatabaseUrl = process.env.NEON_AUDIT_DATABASE_URL;
  if (!rawDatabaseUrl) {
    throw new Error("Configure o segredo NEON_AUDIT_DATABASE_URL com uma credencial dedicada somente leitura.");
  }

  const connectionString = assertNeonReadOnlyAuditTarget(rawDatabaseUrl);
  const client = new Client({
    ...securePostgresClientConfig(connectionString),
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
    query_timeout: 20_000,
    application_name: "cidadao-rag-readonly-schema-audit",
  });

  let connected = false;
  try {
    await client.connect();
    connected = true;

    await client.query("BEGIN READ ONLY");
    try {
      await client.query("SET LOCAL statement_timeout = '15s'");
      await client.query("SET LOCAL lock_timeout = '3s'");

      const metadataResult = await client.query<DatabaseMetadata>(`
        SELECT
          current_database() AS database_name,
          current_user AS role_name,
          current_setting('server_version') AS server_version,
          current_setting('transaction_read_only') AS transaction_read_only
      `);
      const metadata = metadataResult.rows[0];
      if (!metadata || metadata.transaction_read_only !== "on") {
        throw new Error("A conexão não confirmou transaction_read_only=on.");
      }

      const roleResult = await client.query<RoleSafety>(`
        SELECT
          role_data.rolsuper AS is_superuser,
          role_data.rolcreatedb AS role_can_create_databases,
          role_data.rolcreaterole AS can_create_roles,
          EXISTS (
            SELECT 1
            FROM pg_auth_members AS membership
            WHERE membership.member = role_data.oid
          ) AS has_role_memberships,
          role_data.rolreplication AS can_replicate,
          role_data.rolbypassrls AS can_bypass_rls,
          EXISTS (
            SELECT 1
            FROM pg_namespace AS namespace_data
            WHERE namespace_data.nspname IN ('public', 'auth')
              AND has_schema_privilege(current_user, namespace_data.oid, 'CREATE')
          ) AS can_create_application_schema,
          EXISTS (
            SELECT 1
            FROM pg_namespace AS namespace_data
            WHERE namespace_data.nspname IN ('public', 'auth')
              AND namespace_data.nspowner = role_data.oid
          ) AS owns_application_schema,
          EXISTS (
            SELECT 1
            FROM pg_class AS relation_data
            JOIN pg_namespace AS namespace_data
              ON namespace_data.oid = relation_data.relnamespace
            WHERE namespace_data.nspname IN ('public', 'auth')
              AND relation_data.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND NOT (
                namespace_data.nspname = 'public'
                AND relation_data.relname = 'schema_migrations'
              )
              AND has_table_privilege(current_user, relation_data.oid, 'SELECT')
          ) AS can_read_application_data,
          EXISTS (
            SELECT 1
            FROM pg_class AS relation_data
            JOIN pg_namespace AS namespace_data
              ON namespace_data.oid = relation_data.relnamespace
            WHERE namespace_data.nspname IN ('public', 'auth')
              AND relation_data.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND (
                relation_data.relowner = role_data.oid
                OR has_table_privilege(current_user, relation_data.oid, 'INSERT')
                OR has_table_privilege(current_user, relation_data.oid, 'UPDATE')
                OR has_table_privilege(current_user, relation_data.oid, 'DELETE')
                OR has_table_privilege(current_user, relation_data.oid, 'TRUNCATE')
                OR has_table_privilege(current_user, relation_data.oid, 'TRIGGER')
              )
          ) AS can_write_application_relations,
          EXISTS (
            SELECT 1
            FROM pg_class AS sequence_data
            JOIN pg_namespace AS namespace_data
              ON namespace_data.oid = sequence_data.relnamespace
            WHERE namespace_data.nspname IN ('public', 'auth')
              AND sequence_data.relkind = 'S'
              AND (
                sequence_data.relowner = role_data.oid
                OR has_sequence_privilege(current_user, sequence_data.oid, 'USAGE')
                OR has_sequence_privilege(current_user, sequence_data.oid, 'UPDATE')
              )
          ) AS can_write_application_sequences,
          has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_database_objects
        FROM pg_roles AS role_data
        WHERE role_data.rolname = current_user
      `);
      const roleSafety = roleResult.rows[0];
      if (!roleSafety) {
        throw new Error("Não foi possível verificar os privilégios da role de auditoria.");
      }

      const unsafePrivileges = Object.entries(roleSafety)
        .filter(([, enabled]) => enabled)
        .map(([privilege]) => privilege);
      if (unsafePrivileges.length > 0) {
        throw new Error(
          "A role de auditoria possui privilégios incompatíveis com o perfil somente leitura: " +
          unsafePrivileges.join(", ")
        );
      }

      const [schemas, tables, columns, constraints, indexes, extensions] = await Promise.all([
        client.query(`
          SELECT
            namespace_data.nspname AS schema_name,
            pg_get_userbyid(namespace_data.nspowner) AS schema_owner
          FROM pg_namespace AS namespace_data
          WHERE namespace_data.nspname IN ('public', 'auth')
          ORDER BY namespace_data.nspname
        `),
        client.query(`
          SELECT
            namespace_data.nspname AS table_schema,
            relation_data.relname AS table_name,
            CASE relation_data.relkind
              WHEN 'r' THEN 'BASE TABLE'
              WHEN 'p' THEN 'BASE TABLE'
              WHEN 'v' THEN 'VIEW'
              WHEN 'm' THEN 'MATERIALIZED VIEW'
              WHEN 'f' THEN 'FOREIGN TABLE'
            END AS table_type
          FROM pg_class AS relation_data
          JOIN pg_namespace AS namespace_data
            ON namespace_data.oid = relation_data.relnamespace
          WHERE namespace_data.nspname IN ('public', 'auth')
            AND relation_data.relkind IN ('r', 'p', 'v', 'm', 'f')
          ORDER BY namespace_data.nspname, relation_data.relname
        `),
        client.query(`
          SELECT
            namespace_data.nspname AS table_schema,
            relation_data.relname AS table_name,
            attribute_data.attname AS column_name,
            attribute_data.attnum AS ordinal_position,
            pg_catalog.format_type(attribute_data.atttypid, attribute_data.atttypmod) AS data_type,
            CASE WHEN attribute_data.attnotnull THEN 'NO' ELSE 'YES' END AS is_nullable
          FROM pg_attribute AS attribute_data
          JOIN pg_class AS relation_data
            ON relation_data.oid = attribute_data.attrelid
          JOIN pg_namespace AS namespace_data
            ON namespace_data.oid = relation_data.relnamespace
          WHERE namespace_data.nspname IN ('public', 'auth')
            AND relation_data.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND attribute_data.attnum > 0
            AND NOT attribute_data.attisdropped
          ORDER BY namespace_data.nspname, relation_data.relname, attribute_data.attnum
        `),
        client.query(`
          SELECT
            namespace_data.nspname AS schema_name,
            relation_data.relname AS table_name,
            constraint_data.conname AS constraint_name,
            constraint_data.contype AS constraint_type,
            pg_get_constraintdef(constraint_data.oid) AS definition
          FROM pg_constraint AS constraint_data
          JOIN pg_class AS relation_data
            ON relation_data.oid = constraint_data.conrelid
          JOIN pg_namespace AS namespace_data
            ON namespace_data.oid = relation_data.relnamespace
          WHERE namespace_data.nspname IN ('public', 'auth')
          ORDER BY namespace_data.nspname, relation_data.relname, constraint_data.conname
        `),
        client.query(`
          SELECT
            namespace_data.nspname AS schema_name,
            table_data.relname AS table_name,
            index_data.relname AS index_name,
            pg_catalog.pg_get_indexdef(index_data.oid) AS index_definition
          FROM pg_index AS index_metadata
          JOIN pg_class AS table_data
            ON table_data.oid = index_metadata.indrelid
          JOIN pg_class AS index_data
            ON index_data.oid = index_metadata.indexrelid
          JOIN pg_namespace AS namespace_data
            ON namespace_data.oid = table_data.relnamespace
          WHERE namespace_data.nspname IN ('public', 'auth')
          ORDER BY namespace_data.nspname, table_data.relname, index_data.relname
        `),
        client.query(`
          SELECT extname AS extension_name, extversion AS extension_version
          FROM pg_extension
          ORDER BY extname
        `),
      ]);

      const migrationTableResult = await client.query<{ exists: boolean }>(`
        SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists
      `);
      const hasMigrationHistory = migrationTableResult.rows[0]?.exists === true;
      const migrationHistory = hasMigrationHistory
        ? await client.query(`
            SELECT version, filename, checksum, applied_at
            FROM public.schema_migrations
            ORDER BY version
          `)
        : { rows: [] };

      const report = {
        generated_at: new Date().toISOString(),
        access_mode: "READ ONLY",
        database: {
          name: metadata.database_name,
          role: metadata.role_name,
          server_version: metadata.server_version,
          transaction_read_only: metadata.transaction_read_only,
        },
        role_safety: roleSafety,
        schemas: schemas.rows,
        tables: tables.rows,
        columns: columns.rows,
        constraints: constraints.rows,
        indexes: indexes.rows,
        extensions: extensions.rows,
        migration_history: {
          present: hasMigrationHistory,
          rows: migrationHistory.rows,
        },
      };

      await client.query("COMMIT");
      await writeFile("neon-readonly-audit.json", JSON.stringify(report, null, 2) + "\n", "utf-8");

      console.log("Auditoria somente leitura do Neon concluída.");
      console.log("Schemas inventariados: " + schemas.rowCount);
      console.log("Tabelas inventariadas: " + tables.rowCount);
      console.log("Colunas inventariadas: " + columns.rowCount);
      console.log("Extensões instaladas: " + extensions.rowCount);
      console.log("Histórico de migrations: " + (hasMigrationHistory ? migrationHistory.rows.length + " registros" : "não encontrado"));
      console.log("Nenhum dado de usuário ou documento foi consultado.");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  } finally {
    if (connected) await client.end();
  }
}

main().catch((error: unknown) => {
  const rawUrl = process.env.NEON_AUDIT_DATABASE_URL ?? "";
  const message = error instanceof Error ? error.message : "Erro desconhecido";
  console.error(
    "Falha na auditoria read-only do Neon: " + message.replace(rawUrl, "[URL REDIGIDA]")
  );
  process.exitCode = 1;
});
