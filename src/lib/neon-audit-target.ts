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


export interface NeonAuditEndpointMetadata {
  compute_endpoint_id: string;
  pooled: boolean;
}

/**
 * Returns only the non-secret compute endpoint identifier and pooling mode.
 * Deliberately does not return the hostname, connection URL, region, or credentials.
 */
export function getNeonAuditEndpointMetadata(
  connectionString: string
): NeonAuditEndpointMetadata {
  const validated = assertNeonReadOnlyAuditTarget(connectionString);
  const hostname = new URL(validated).hostname.toLowerCase();
  const endpointLabel = hostname.split(".")[0] ?? "";
  const pooled = endpointLabel.endsWith("-pooler");
  const computeEndpointId = pooled
    ? endpointLabel.slice(0, -"-pooler".length)
    : endpointLabel;

  if (!/^ep-[a-z0-9-]+$/.test(computeEndpointId)) {
    throw new Error("Não foi possível extrair o ID do compute endpoint Neon do hostname.");
  }

  return {
    compute_endpoint_id: computeEndpointId,
    pooled,
  };
}
