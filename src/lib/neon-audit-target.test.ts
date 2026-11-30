import { describe, expect, it } from "vitest";
import { assertNeonReadOnlyAuditTarget } from "./neon-audit-target";

describe("assertNeonReadOnlyAuditTarget", () => {
  it("aceita endpoints PostgreSQL Neon com sslmode=require", () => {
    expect(() =>
      assertNeonReadOnlyAuditTarget(
        "postgresql://auditor:secret@ep-example-pooler.us-east-1.aws.neon.tech/cidadao?sslmode=require"
      )
    ).not.toThrow();
  });

  it("rejeita hosts que não pertencem ao Neon", () => {
    expect(() =>
      assertNeonReadOnlyAuditTarget("postgresql://auditor:secret@db.example.com/cidadao")
    ).toThrow("endpoint Neon");
  });

  it("rejeita hosts não PostgreSQL e database ausente", () => {
    expect(() =>
      assertNeonReadOnlyAuditTarget("https://ep-example.neon.tech/cidadao")
    ).toThrow("endpoint Neon");
    expect(() =>
      assertNeonReadOnlyAuditTarget("postgresql://auditor:secret@ep-example.neon.tech/")
    ).toThrow("endpoint Neon");
  });

  it.each(["host", "hostaddr", "service", "servicefile", "options"])(
    "rejeita parâmetro %s que pode alterar o destino da conexão",
    (parameter) => {
      expect(() =>
        assertNeonReadOnlyAuditTarget(
          `postgresql://auditor:secret@ep-example.neon.tech/cidadao?${parameter}=db.example.com`
        )
      ).toThrow("sobrescrever o destino");
    }
  );
});
