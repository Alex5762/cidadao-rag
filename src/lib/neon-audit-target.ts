const ALLOWED_NEON_HOST_SUFFIX = ".neon.tech";
const CONNECTION_OVERRIDE_PARAMETERS = new Set([
  "host",
  "hostaddr",
  "service",
  "servicefile",
  "options",
]);

/**
 * Accepts only Neon PostgreSQL URLs and rejects libpq parameters that can
 * redirect the connection away from the hostname being inspected.
 */
export function assertNeonReadOnlyAuditTarget(connectionString: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("NEON_AUDIT_DATABASE_URL deve ser uma URL PostgreSQL válida.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !hostname.endsWith(ALLOWED_NEON_HOST_SUFFIX) ||
    !parsed.pathname || parsed.pathname === "/" ||
    parsed.hash
  ) {
    throw new Error("A auditoria aceita somente uma URL PostgreSQL de um endpoint Neon.");
  }

  for (const key of parsed.searchParams.keys()) {
    if (CONNECTION_OVERRIDE_PARAMETERS.has(key.toLowerCase())) {
      throw new Error("A URL de auditoria não pode sobrescrever o destino Neon por parâmetros de conexão.");
    }
  }

  return connectionString;
}

/**
 * Returns only the validated Neon hostname; it never includes credentials,
 * database path, or connection parameters.
 */
export function getNeonAuditEndpointHostname(connectionString: string): string {
  assertNeonReadOnlyAuditTarget(connectionString);
  return new URL(connectionString).hostname.toLowerCase();
}
