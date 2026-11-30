const ALLOWED_LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const CONNECTION_OVERRIDE_PARAMETERS = new Set([
  "host",
  "hostaddr",
  "service",
  "servicefile",
  "ssl",
  "sslmode",
  "sslcert",
  "sslkey",
  "sslrootcert",
]);

/**
 * Rejects PostgreSQL URI parameters that can override the authority host
 * after URL.hostname has been checked. This keeps schema generation isolated
 * to the disposable local PostgreSQL service.
 */
export function assertLocalAuthSchemaDatabaseUrl(connectionString: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("AUTH_SCHEMA_DATABASE_URL deve ser uma URL PostgreSQL válida.");
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !ALLOWED_LOOPBACK_HOSTS.has(hostname)
  ) {
    throw new Error("O gerador de schema só pode usar PostgreSQL local/descartável.");
  }

  for (const key of parsed.searchParams.keys()) {
    if (CONNECTION_OVERRIDE_PARAMETERS.has(key.toLowerCase())) {
      throw new Error(
        "AUTH_SCHEMA_DATABASE_URL não pode sobrescrever o host local por parâmetros da URL."
      );
    }
  }

  return connectionString;
}
