import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertNeonAuditConnectionIdentity } from "./neon-audit-identity";

const expectedIdentity = {
  role_name: "cidadao_rag_auditor",
  database_name: "neondb",
};

describe("Neon audit connection identity", () => {
  it("accepts the dedicated audit role and expected database", () => {
    expect(() => assertNeonAuditConnectionIdentity(expectedIdentity)).not.toThrow();
  });

  it("rejects an administrative or otherwise unexpected role", () => {
    expect(() =>
      assertNeonAuditConnectionIdentity({
        ...expectedIdentity,
        role_name: "neondb_owner",
      })
    ).toThrow("A conexão da auditoria deve utilizar a role cidadao_rag_auditor.");
  });

  it("checks identity before privilege checks and schema inventory", () => {
    const auditScript = readFileSync(
      new URL("../../scripts/audit-neon-schema.ts", import.meta.url),
      "utf8"
    );
    const identityCheck = auditScript.indexOf("assertNeonAuditConnectionIdentity(metadata)");
    const privilegeCheck = auditScript.indexOf("const roleResult");
    const inventory = auditScript.indexOf("        schemas,", privilegeCheck);

    expect(identityCheck).toBeGreaterThanOrEqual(0);
    expect(privilegeCheck).toBeGreaterThan(identityCheck);
    expect(inventory).toBeGreaterThan(privilegeCheck);
  });

  it("rejects an unexpected database", () => {
    expect(() =>
      assertNeonAuditConnectionIdentity({
        ...expectedIdentity,
        database_name: "other_database",
      })
    ).toThrow("A auditoria deve conectar exclusivamente ao database neondb.");
  });
});
