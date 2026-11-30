import { describe, expect, it } from "vitest";
import { assertLocalAuthSchemaDatabaseUrl } from "./auth-schema-connection";

describe("assertLocalAuthSchemaDatabaseUrl", () => {
  it("aceita PostgreSQL em loopback IPv4, IPv6 e localhost", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      expect(() =>
        assertLocalAuthSchemaDatabaseUrl(
          `postgresql://user:pass@${host}:5432/auth_schema`
        )
      ).not.toThrow();
    }
  });

  it("rejeita hosts remotos", () => {
    expect(() =>
      assertLocalAuthSchemaDatabaseUrl("postgresql://user:pass@db.example.com/auth_schema")
    ).toThrow("local/descartável");
  });

  it.each(["host", "hostaddr", "service", "servicefile", "ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"])(
    "rejeita o parâmetro PostgreSQL %s que pode alterar o destino da conexão",
    (parameter) => {
      expect(() =>
        assertLocalAuthSchemaDatabaseUrl(
          `postgresql://user:pass@localhost:5432/auth_schema?${parameter}=db.example.com`
        )
      ).toThrow("sobrescrever o host local");
    }
  );

  it("rejeita URLs e protocolos inválidos", () => {
    expect(() => assertLocalAuthSchemaDatabaseUrl("not-a-url")).toThrow(
      "URL PostgreSQL válida"
    );
    expect(() =>
      assertLocalAuthSchemaDatabaseUrl("https://localhost/auth_schema")
    ).toThrow("local/descartável");
  });
});
