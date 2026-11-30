import { describe, expect, it } from "vitest";
import {
  createSecurePostgresClient,
  securePostgresClientConfig,
} from "./secure-postgres";

describe("securePostgresClientConfig", () => {
  it("forces certificate validation for PostgreSQL URLs", () => {
    const config = securePostgresClientConfig(
      "postgresql://rag_user:secret@db.example.test:5432/cidadao?application_name=cidadao"
    );

    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(config.connectionString).toContain("application_name=cidadao");
    expect(config.connectionString).not.toMatch(/[?&]ssl(?:mode)?=/i);
  });

  it("removes URL SSL modes that could override the explicit TLS object", () => {
    const config = securePostgresClientConfig(
      "postgres://user:secret@db.example.test/db?sslmode=disable&ssl=true&connect_timeout=10"
    );

    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(config.connectionString).toContain("connect_timeout=10");
    expect(config.connectionString).not.toMatch(/[?&]ssl(?:mode)?=/i);
  });

  it("rejects custom certificate paths instead of silently ignoring them", () => {
    for (const option of ["sslcert", "sslkey", "sslrootcert"]) {
      expect(() =>
        securePostgresClientConfig(
          "postgres://user:secret@db.example.test/db?" + option + "=%2Ftmp%2Fcustom.pem"
        )
      ).toThrow(option);
    }
  });

  it("rejects non-PostgreSQL protocols and invalid URLs", () => {
    expect(() => securePostgresClientConfig("https://example.test")).toThrow(
      "protocolo PostgreSQL obrigatório"
    );
    expect(() => securePostgresClientConfig("not a database URL")).toThrow(
      "DATABASE_URL inválida"
    );
  });

  it("creates a node-postgres client with verified TLS", () => {
    const client = createSecurePostgresClient(
      "postgres://user:secret@db.example.test/db?sslmode=require"
    );

    expect(client).toBeDefined();
    expect((client as unknown as { connectionParameters: { ssl: unknown } })
      .connectionParameters.ssl).toEqual({ rejectUnauthorized: true });
  });
});
