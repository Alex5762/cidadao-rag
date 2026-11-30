import { securePostgresClientConfig } from "./secure-postgres";

export interface AuthEnvironment {
  databaseUrl: string;
  baseURL: string;
  secret: string;
}

export type AuthEnvironmentSource = Record<string, string | undefined>;

/**
 * Valida apenas a configuração server-side de autenticação.
 * Não abre conexão com o PostgreSQL e nunca registra valores secretos.
 */
export function readAuthEnvironment(
  source: AuthEnvironmentSource,
  nodeEnvironment = source.NODE_ENV ?? "development",
): AuthEnvironment {
  const rawDatabaseUrl = source.DATABASE_URL?.trim();
  if (!rawDatabaseUrl) {
    throw new Error("DATABASE_URL é obrigatória para autenticação.");
  }

  let databaseUrl: string;
  try {
    const config = securePostgresClientConfig(rawDatabaseUrl);
    if (!config.connectionString) {
      throw new Error("connectionString ausente");
    }
    databaseUrl = config.connectionString;
  } catch {
    throw new Error("DATABASE_URL deve ser uma URL PostgreSQL válida com TLS verificável.");
  }

  const secret = source.BETTER_AUTH_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET deve possuir pelo menos 32 caracteres.");
  }

  const rawBaseURL = source.BETTER_AUTH_URL?.trim();
  if (!rawBaseURL) {
    throw new Error("BETTER_AUTH_URL é obrigatória para autenticação.");
  }

  let parsedBaseURL: URL;
  try {
    parsedBaseURL = new URL(rawBaseURL);
  } catch {
    throw new Error("BETTER_AUTH_URL deve ser uma URL HTTP(S) válida.");
  }

  if (
    !["http:", "https:"].includes(parsedBaseURL.protocol) ||
    parsedBaseURL.username ||
    parsedBaseURL.password ||
    parsedBaseURL.pathname !== "/" ||
    parsedBaseURL.search ||
    parsedBaseURL.hash
  ) {
    throw new Error("BETTER_AUTH_URL deve conter apenas a origem HTTP(S), sem credenciais ou caminho.");
  }

  if (nodeEnvironment === "production" && parsedBaseURL.protocol !== "https:") {
    throw new Error("BETTER_AUTH_URL deve usar HTTPS em produção.");
  }

  return {
    databaseUrl,
    baseURL: parsedBaseURL.origin,
    secret,
  };
}
