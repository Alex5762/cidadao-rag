import pg from "pg";

const CUSTOM_CERTIFICATE_OPTIONS = ["sslcert", "sslkey", "sslrootcert"] as const;
const SSL_MODE_OPTIONS = ["ssl", "sslmode"] as const;

/**
 * Garante que a configuração SSL explícita do node-postgres não seja substituída
 * por parâmetros equivalentes da connection string.
 *
 * Este projeto usa o trust store padrão do Node/OpenSSL. Certificados
 * personalizados precisam de uma configuração de TLS explícita e não são
 * aceitos silenciosamente pela URL.
 */
export function securePostgresClientConfig(connectionString: string): pg.ClientConfig {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL inválida: use uma URL postgres:// ou postgresql://");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL inválida: protocolo PostgreSQL obrigatório");
  }

  const queryKeys = [...parsed.searchParams.keys()];
  const customCertificateOption = queryKeys.find((key) =>
    CUSTOM_CERTIFICATE_OPTIONS.includes(
      key.toLowerCase() as (typeof CUSTOM_CERTIFICATE_OPTIONS)[number]
    )
  );
  if (customCertificateOption) {
    throw new Error(
      "DATABASE_URL contém " + customCertificateOption +
      "; certificados personalizados devem ser configurados no código TLS, não na URL"
    );
  }

  for (const key of queryKeys) {
    if (SSL_MODE_OPTIONS.includes(key.toLowerCase() as (typeof SSL_MODE_OPTIONS)[number])) {
      parsed.searchParams.delete(key);
    }
  }

  return {
    connectionString: parsed.toString(),
    ssl: { rejectUnauthorized: true },
  };
}

export function createSecurePostgresClient(connectionString: string): pg.Client {
  return new pg.Client(securePostgresClientConfig(connectionString));
}
