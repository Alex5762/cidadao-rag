import { describe, expect, it } from "vitest";
import { readAuthEnvironment } from "./auth-environment";

const validEnvironment = {
  DATABASE_URL: "postgresql://rag:secret@db.example.test:5432/cidadao?sslmode=require",
  BETTER_AUTH_SECRET: "a-strong-test-secret-with-more-than-32-chars",
  BETTER_AUTH_URL: "https://cidadao.example.test/",
};

describe("readAuthEnvironment", () => {
  it("normaliza a origem e exige TLS verificável para PostgreSQL", () => {
    const result = readAuthEnvironment(validEnvironment, "production");

    expect(result.baseURL).toBe("https://cidadao.example.test");
    expect(result.databaseUrl).not.toMatch(/[?&]ssl(?:mode)?=/i);
    expect(result.secret).toBe(validEnvironment.BETTER_AUTH_SECRET);
  });

  it("aceita HTTP somente em desenvolvimento", () => {
    const result = readAuthEnvironment(
      { ...validEnvironment, BETTER_AUTH_URL: "http://localhost:3000" },
      "development",
    );

    expect(result.baseURL).toBe("http://localhost:3000");
    expect(() =>
      readAuthEnvironment(
        { ...validEnvironment, BETTER_AUTH_URL: "http://localhost:3000" },
        "production",
      ),
    ).toThrow("HTTPS em produção");
  });

  it("rejeita DATABASE_URL ausente ou fora do protocolo PostgreSQL", () => {
    expect(() =>
      readAuthEnvironment({ ...validEnvironment, DATABASE_URL: "" }),
    ).toThrow("DATABASE_URL é obrigatória");

    expect(() =>
      readAuthEnvironment({
        ...validEnvironment,
        DATABASE_URL: "https://db.example.test",
      }),
    ).toThrow("URL PostgreSQL válida");
  });

  it("rejeita segredo ausente ou curto", () => {
    expect(() =>
      readAuthEnvironment({ ...validEnvironment, BETTER_AUTH_SECRET: "" }),
    ).toThrow("pelo menos 32 caracteres");

    expect(() =>
      readAuthEnvironment({ ...validEnvironment, BETTER_AUTH_SECRET: "short" }),
    ).toThrow("pelo menos 32 caracteres");
  });

  it("rejeita base URL inválida, com caminho ou credenciais", () => {
    for (const BETTER_AUTH_URL of [
      "not-a-url",
      "https://cidadao.example.test/api",
      "https://user:pass@cidadao.example.test",
      "ftp://cidadao.example.test",
    ]) {
      expect(() =>
        readAuthEnvironment({ ...validEnvironment, BETTER_AUTH_URL }, "production"),
      ).toThrow();
    }
  });

  it("não aceita certificado personalizado embutido na URL", () => {
    expect(() =>
      readAuthEnvironment(
        {
          ...validEnvironment,
          DATABASE_URL: "postgres://rag:secret@db.example.test/db?sslrootcert=%2Ftmp%2Fca.pem",
        },
        "production",
      ),
    ).toThrow("URL PostgreSQL válida");
  });
});
