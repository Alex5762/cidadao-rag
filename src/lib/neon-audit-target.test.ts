import { describe, expect, it } from "vitest";
import {
  assertNeonReadOnlyAuditTarget,
  getNeonAuditEndpointMetadata,
} from "./neon-audit-target";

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


describe("getNeonAuditEndpointMetadata", () => {
  it("retorna somente o ID do compute endpoint para conexão direta", () => {
    expect(
      getNeonAuditEndpointMetadata(
        "postgresql://auditor:secret@ep-cool-darkness-a1b2c3d4.us-east-2.aws.neon.tech/neondb?sslmode=require"
      )
    ).toEqual({
      compute_endpoint_id: "ep-cool-darkness-a1b2c3d4",
      pooled: false,
    });
  });

  it("remove o sufixo -pooler sem alterar o ID do compute", () => {
    expect(
      getNeonAuditEndpointMetadata(
        "postgresql://auditor:secret@ep-cool-darkness-a1b2c3d4-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require"
      )
    ).toEqual({
      compute_endpoint_id: "ep-cool-darkness-a1b2c3d4",
      pooled: true,
    });
  });

  it("não devolve hostname, região, URL ou credenciais", () => {
    const metadata = getNeonAuditEndpointMetadata(
      "postgresql://auditor:secret@ep-cool-darkness-a1b2c3d4-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require"
    );

    expect(Object.keys(metadata).sort()).toEqual(["compute_endpoint_id", "pooled"]);
    expect(JSON.stringify(metadata)).not.toContain("secret");
    expect(JSON.stringify(metadata)).not.toContain("neon.tech");
    expect(JSON.stringify(metadata)).not.toContain("us-east-2");
  });

  it("rejeita endpoint Neon cujo primeiro rótulo não tenha formato de compute ID", () => {
    expect(() =>
      getNeonAuditEndpointMetadata(
        "postgresql://auditor:secret@database.neon.tech/neondb"
      )
    ).toThrow("ID do compute endpoint");
  });
});
